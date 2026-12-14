import { FlowAuthOrCreditError, probeAudioDurationMs } from '@studio/providers';
import {
  BrandProfile,
  CaptionWord,
  CaptionWordSchema,
  CoverProps,
  EpisodeBrief,
  PipelineState,
  Script,
  Shot,
} from '@studio/schema';
import { z } from 'zod';
import { MediaGate } from '../media/media-gate.js';
import { StudioContext } from '../queue/job-queue.js';
import { JobQueue } from '../queue/job-queue.js';
import { buildEpisodePackage } from './package.service.js';
import { runEpisodeQa } from './qa.service.js';

class HttpStatusError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'HttpStatusError';
  }
}

export class PipelineService {
  private activeRuns = new Map<string, Promise<void>>();
  private cancelledRuns = new Set<string>();

  constructor(
    private readonly ctx: StudioContext,
    private readonly queue: JobQueue,
    private readonly mediaGate: MediaGate,
    private readonly toMediaUrl: (storageKey: string) => string = (k) => `/api/storage/${k}`
  ) {}

  private setState(episodeId: string, state: PipelineState): PipelineState {
    this.ctx.episodesRepo.updatePipelineState(episodeId, state);
    this.ctx.eventBus?.emit({ type: 'episode:updated', episodeId });
    return state;
  }

  private isCancelled(episodeId: string): boolean {
    return this.cancelledRuns.has(episodeId);
  }

  public waitForRun(episodeId: string): Promise<void> {
    return this.activeRuns.get(episodeId) ?? Promise.resolve();
  }

  private assertGatesPassed(episodeId: string) {
    const episode = this.ctx.episodesRepo.getById(episodeId);
    if (!episode) throw new HttpStatusError(404, `Episode "${episodeId}" not found`);
    if (!episode.scriptApproved) {
      throw new HttpStatusError(409, 'دروازه ۱ (تأیید سناریو و دکوپاژ) هنوز تأیید نشده است.');
    }
    if (!episode.audioApproved) {
      throw new HttpStatusError(409, 'دروازه ۲ (تأیید صدا) هنوز تأیید نشده است.');
    }
    const audioArt = this.ctx.artifactsRepo.getCurrent(episode.id, 'audio');
    if (!audioArt || !this.ctx.storage.exists(audioArt.storageKey)) {
      throw new HttpStatusError(409, 'فایل صوتی نریشن هنوز تولید یا آپلود نشده است.');
    }
    return episode;
  }

  private async buildLockedShots(params: {
    episodeId: string;
    script: Script;
    brand: BrandProfile;
    brief: EpisodeBrief | null;
    coverProps: CoverProps | null;
    narrationDurationMs: number;
    captions: CaptionWord[];
  }): Promise<Shot[]> {
    const { episodeId, script, brand, brief, coverProps, narrationDurationMs, captions } = params;

    const segmentStartMs = new Map<string, number>();
    for (const word of captions) {
      if (!segmentStartMs.has(word.segmentId)) {
        segmentStartMs.set(word.segmentId, word.startMs);
      }
    }
    const fallbackStepMs = narrationDurationMs / Math.max(1, script.scenes.length);
    const rawStarts = script.scenes.map((scene, idx) => {
      if (idx === 0) return 0;
      const ts = segmentStartMs.get(scene.segmentIds[0]);
      return ts !== undefined ? Math.round(ts) : Math.round(idx * fallbackStepMs);
    });

    const shots: Shot[] = [];
    const seenKeys = new Set<string>();
    const refKeys = (brief?.sourceImageKeys ?? []).filter((k) => this.ctx.storage.exists(k)).slice(0, 3);

    for (let idx = 0; idx < script.scenes.length; idx++) {
      const scene = script.scenes[idx];
      if ((scene.kind !== 'clip' && scene.kind !== 'still') || !scene.shotKey) continue;
      if (seenKeys.has(scene.shotKey)) continue;
      seenKeys.add(scene.shotKey);

      const startMs = rawStarts[idx];
      const nextStart = idx < script.scenes.length - 1 ? rawStarts[idx + 1] : narrationDurationMs;
      const durationSec = Math.min(15, Math.max(3, Math.ceil((Math.max(startMs + 500, nextStart) - startMs) / 1000)));

      const prompt =
        scene.decoupage?.visualPrompt?.trim() ||
        scene.decoupage?.action?.trim() ||
        `${script.title} visual scene ${scene.id}`;

      if (scene.kind === 'clip') {
        shots.push({
          shotKey: scene.shotKey,
          type: 'video',
          prompt,
          aspectRatio: '9:16',
          durationSec,
          ...(refKeys.length > 0 ? { referenceAssetKeys: refKeys } : {}),
        });
      } else {
        shots.push({
          shotKey: scene.shotKey,
          type: 'image',
          prompt,
          aspectRatio: '9:16',
          ...(refKeys.length > 0 ? { referenceAssetKeys: refKeys } : {}),
        });
      }
    }

    // Add raw cover image shot if coverProps exists and no raw image exists on disk yet
    const existingCoverAsset = this.ctx.artifactsRepo.getCurrent(episodeId, 'assets', 'cover');
    const hasCoverFile =
      (coverProps?.rawImageKey && this.ctx.storage.exists(coverProps.rawImageKey)) ||
      (existingCoverAsset && this.ctx.storage.exists(existingCoverAsset.storageKey));

    if (coverProps && !hasCoverFile) {
      shots.push({
        shotKey: 'cover',
        type: 'image',
        prompt: coverProps.rawImagePrompt?.trim() || brand.media.coverStylePrompt,
        aspectRatio: '9:16',
        ...(refKeys.length > 0 ? { referenceAssetKeys: refKeys } : {}),
      });
    }

    return shots;
  }

  private async runAlignAndBuildShots(episodeId: string): Promise<Shot[]> {
    const episode = this.ctx.episodesRepo.getById(episodeId)!;
    const brand = this.ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId)!;
    const script = this.ctx.episodesRepo.parseScript(episode);
    if (!script) throw new Error('اسکریپت ذخیره نشده است.');

    const steps = this.ctx.stepsRepo.listByEpisode(episodeId);
    const tsStep = steps.find((s) => s.step === 'timestamps');
    let tsArt = this.ctx.artifactsRepo.getCurrent(episodeId, 'timestamps');

    if (!tsArt || !this.ctx.storage.exists(tsArt.storageKey) || tsStep?.status === 'stale' || tsStep?.status === 'failed') {
      await this.queue.enqueueAndWait({ episodeId, type: 'align' });
      tsArt = this.ctx.artifactsRepo.getCurrent(episodeId, 'timestamps');
    }

    if (!tsArt || !this.ctx.storage.exists(tsArt.storageKey)) {
      throw new Error('تایم‌کد کلمه‌ای پس از هم‌ترازی تولید نشد.');
    }

    const captionsBuf = await this.ctx.storage.readBuffer(tsArt.storageKey);
    const captions = z.array(CaptionWordSchema).parse(JSON.parse(captionsBuf.toString('utf8')));

    const audioArt = this.ctx.artifactsRepo.getCurrent(episodeId, 'audio')!;
    const narrationDurationMs =
      audioArt.durationMs ??
      (await probeAudioDurationMs(this.ctx.storage.resolveKey(audioArt.storageKey)));

    const coverProps = this.ctx.episodesRepo.parseCoverProps(episode);
    const brief = this.ctx.episodesRepo.parseBrief(episode);

    return this.buildLockedShots({
      episodeId,
      script,
      brand: brand.profile,
      brief,
      coverProps,
      narrationDurationMs,
      captions,
    });
  }

  private async continueAfterMedia(
    episodeId: string,
    startedAt: string,
    options: { skipVideoIfCoverOnly?: boolean } = {}
  ): Promise<void> {
    if (this.isCancelled(episodeId)) return;

    let episode = this.ctx.episodesRepo.getById(episodeId)!;
    let coverProps = this.ctx.episodesRepo.parseCoverProps(episode);
    const coverAsset = this.ctx.artifactsRepo.getCurrent(episodeId, 'assets', 'cover');

    if (coverProps) {
      if (coverAsset && this.ctx.storage.exists(coverAsset.storageKey) && coverProps.rawImageKey !== coverAsset.storageKey) {
        coverProps = this.ctx.episodesRepo.saveCoverProps(episodeId, {
          ...coverProps,
          rawImageKey: coverAsset.storageKey,
        });
      }
      if (coverProps.rawImageKey && this.ctx.storage.exists(coverProps.rawImageKey)) {
        this.setState(episodeId, { active: true, stage: 'render_cover', startedAt });
        await this.queue.enqueueAndWait({ episodeId, type: 'render_cover' });
      }
    }

    if (this.isCancelled(episodeId)) return;

    if (!options.skipVideoIfCoverOnly) {
      this.setState(episodeId, { active: true, stage: 'render_video', startedAt });
      await this.queue.enqueueAndWait({ episodeId, type: 'render_video' });
    }

    if (this.isCancelled(episodeId)) return;

    this.setState(episodeId, { active: true, stage: 'qa', startedAt });
    await runEpisodeQa(this.ctx, episodeId, this.toMediaUrl);

    if (this.isCancelled(episodeId)) return;

    this.setState(episodeId, { active: true, stage: 'package', startedAt });
    await buildEpisodePackage(this.ctx, episodeId, {});

    if (this.isCancelled(episodeId)) return;

    this.setState(episodeId, {
      active: false,
      stage: 'done',
      startedAt,
      finishedAt: new Date().toISOString(),
    });
  }

  private launchRun(episodeId: string, runner: () => Promise<void>): PipelineState {
    if (this.activeRuns.has(episodeId)) {
      throw new HttpStatusError(409, 'خط تولید برای این قسمت هم‌اکنون در حال اجرا است.');
    }
    this.cancelledRuns.delete(episodeId);

    const p = runner().finally(() => {
      this.activeRuns.delete(episodeId);
    });
    this.activeRuns.set(episodeId, p);
    return this.ctx.episodesRepo.parsePipelineState(this.ctx.episodesRepo.getById(episodeId)!);
  }

  public start(episodeId: string): PipelineState {
    this.assertGatesPassed(episodeId);
    const startedAt = new Date().toISOString();
    this.setState(episodeId, { active: true, stage: 'align', startedAt });

    return this.launchRun(episodeId, async () => {
      try {
        if (this.isCancelled(episodeId)) return;
        const shots = await this.runAlignAndBuildShots(episodeId);

        if (this.isCancelled(episodeId)) return;
        if (shots.length > 0) {
          this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });
          const reqRes = await this.mediaGate.requestMedia(episodeId, shots);
          if (reqRes.createdJobs.length > 0) {
            if (reqRes.mode !== 'direct-mcp') {
              this.setState(episodeId, {
                active: true,
                stage: 'paused_for_flow',
                startedAt,
                lastError: 'اتصال مستقیم flow-mcp تنظیم نشده است؛ منتظر تکمیل مدیا.',
              });
              return;
            }
            void this.queue.pump();
            for (const item of reqRes.createdJobs) {
              if (this.isCancelled(episodeId)) return;
              await this.queue.waitForJob(item.job.id);
            }
          }
        }

        await this.continueAfterMedia(episodeId, startedAt);
      } catch (err) {
        if (this.isCancelled(episodeId)) return;
        if (err instanceof FlowAuthOrCreditError) {
          this.setState(episodeId, {
            active: true,
            stage: 'paused_for_flow',
            startedAt,
            lastError: err.message,
          });
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        this.setState(episodeId, {
          active: false,
          stage: 'failed',
          startedAt,
          finishedAt: new Date().toISOString(),
          lastError: msg,
        });
      }
    });
  }

  public resume(episodeId: string): PipelineState {
    const episode = this.assertGatesPassed(episodeId);
    const prev = this.ctx.episodesRepo.parsePipelineState(episode);
    const startedAt = prev.startedAt || new Date().toISOString();

    if (this.ctx.settingsRepo.get<boolean>('mediaQueuePaused', false)) {
      this.ctx.settingsRepo.set('mediaQueuePaused', false);
    }
    const activeLabel = this.ctx.settingsRepo.get<string>('activeFlowAccountLabel', 'flow-1');
    const resumedCount = this.ctx.jobsRepo.resumeNeedsReviewMediaJobs(activeLabel);
    if (resumedCount > 0) {
      this.ctx.eventBus?.emit({
        type: 'flow:updated',
        status: this.mediaGate.getFlowStatus(),
      });
    }

    this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });

    return this.launchRun(episodeId, async () => {
      try {
        const steps = this.ctx.stepsRepo.listByEpisode(episodeId);
        const tsStep = steps.find((s) => s.step === 'timestamps');
        const tsArt = this.ctx.artifactsRepo.getCurrent(episodeId, 'timestamps');

        if (!tsArt || !this.ctx.storage.exists(tsArt.storageKey) || tsStep?.status === 'stale') {
          const shots = await this.runAlignAndBuildShots(episodeId);
          if (shots.length > 0) {
            this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });
            const reqRes = await this.mediaGate.requestMedia(episodeId, shots);
            if (reqRes.createdJobs.length > 0) {
              if (reqRes.mode !== 'direct-mcp') {
                this.setState(episodeId, {
                  active: true,
                  stage: 'paused_for_flow',
                  startedAt,
                  lastError: 'اتصال مستقیم flow-mcp تنظیم نشده است.',
                });
                return;
              }
              void this.queue.pump();
              for (const item of reqRes.createdJobs) {
                if (this.isCancelled(episodeId)) return;
                await this.queue.waitForJob(item.job.id);
              }
            }
          }
        } else {
          // Wait for any queued/running media_gen jobs first
          const pendingMediaJobs = this.ctx.jobsRepo
            .list(episodeId)
            .filter((j) => j.type === 'media_gen' && (j.status === 'queued' || j.status === 'running'))
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

          if (pendingMediaJobs.length > 0) {
            if (!this.ctx.flowMcpManager?.isConfigured()) {
              this.setState(episodeId, {
                active: true,
                stage: 'paused_for_flow',
                startedAt,
                lastError: 'اتصال مستقیم flow-mcp تنظیم نشده است.',
              });
              return;
            }
            void this.queue.pump();
            for (const j of pendingMediaJobs) {
              if (this.isCancelled(episodeId)) return;
              await this.queue.waitForJob(j.id);
            }
          }

          // Also ensure any remaining unbuilt shots in shotsJson are requested & completed
          const epNow = this.ctx.episodesRepo.getById(episodeId)!;
          const savedShots: Shot[] = epNow.shotsJson ? JSON.parse(epNow.shotsJson) : [];
          if (savedShots.length > 0) {
            const reqRes = await this.mediaGate.requestMedia(episodeId, savedShots);
            if (reqRes.createdJobs.length > 0) {
              void this.queue.pump();
              for (const item of reqRes.createdJobs) {
                if (this.isCancelled(episodeId)) return;
                await this.queue.waitForJob(item.job.id);
              }
            }
          }
        }

        await this.continueAfterMedia(episodeId, startedAt);
      } catch (err) {
        if (this.isCancelled(episodeId)) return;
        if (err instanceof FlowAuthOrCreditError) {
          this.setState(episodeId, {
            active: true,
            stage: 'paused_for_flow',
            startedAt,
            lastError: err.message,
          });
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        this.setState(episodeId, {
          active: false,
          stage: 'failed',
          startedAt,
          finishedAt: new Date().toISOString(),
          lastError: msg,
        });
      }
    });
  }

  public cancel(episodeId: string): PipelineState {
    const episode = this.ctx.episodesRepo.getById(episodeId);
    if (!episode) throw new HttpStatusError(404, `Episode "${episodeId}" not found`);
    this.cancelledRuns.add(episodeId);

    const activeJobs = this.ctx.jobsRepo
      .list(episodeId)
      .filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'needs_review');
    for (const j of activeJobs) {
      this.queue.cancelJob(j.id);
    }

    return this.setState(episodeId, {
      active: false,
      stage: 'idle',
      lastError: 'توسط کاربر لغو شد.',
    });
  }

  public regenerateSingleShot(episodeId: string, shotKey: string): PipelineState {
    const episode = this.assertGatesPassed(episodeId);
    const brand = this.ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId)!;
    const script = this.ctx.episodesRepo.parseScript(episode);
    const coverProps = this.ctx.episodesRepo.parseCoverProps(episode);

    let allShots: Shot[] = episode.shotsJson ? JSON.parse(episode.shotsJson) : [];
    let targetShot = allShots.find((s) => s.shotKey === shotKey);

    if (!targetShot && shotKey === 'cover' && coverProps) {
      targetShot = {
        shotKey: 'cover',
        type: 'image',
        prompt: coverProps.rawImagePrompt?.trim() || brand.profile.media.coverStylePrompt,
        aspectRatio: '9:16',
      };
      allShots = [...allShots, targetShot];
    } else if (!targetShot && script) {
      const scene = script.scenes.find((s) => s.shotKey === shotKey);
      if (scene && (scene.kind === 'clip' || scene.kind === 'still')) {
        targetShot = {
          shotKey,
          type: scene.kind === 'clip' ? 'video' : 'image',
          prompt:
            scene.decoupage?.visualPrompt?.trim() ||
            scene.decoupage?.action?.trim() ||
            script.title,
          aspectRatio: '9:16',
          ...(scene.kind === 'clip' ? { durationSec: 5 } : {}),
        };
        allShots = [...allShots, targetShot];
      }
    }

    if (!targetShot) {
      throw new HttpStatusError(404, `Shot "${shotKey}" not found on episode "${episodeId}"`);
    }

    const startedAt = new Date().toISOString();
    this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });

    return this.launchRun(episodeId, async () => {
      try {
        const reqRes = await this.mediaGate.requestMedia(episodeId, allShots, {
          forceShotKeys: [shotKey],
        });
        const targetJobs = reqRes.createdJobs.filter((c) => c.shot.shotKey === shotKey);
        if (targetJobs.length > 0) {
          if (reqRes.mode !== 'direct-mcp') {
            this.setState(episodeId, {
              active: true,
              stage: 'paused_for_flow',
              startedAt,
              lastError: 'اتصال مستقیم flow-mcp تنظیم نشده است.',
            });
            return;
          }
          void this.queue.pump();
          for (const item of reqRes.createdJobs) {
            if (this.isCancelled(episodeId)) return;
            await this.queue.waitForJob(item.job.id);
          }
        }

        if (this.isCancelled(episodeId)) return;

        if (shotKey === 'cover') {
          const epNow = this.ctx.episodesRepo.getById(episodeId)!;
          const curCover = this.ctx.episodesRepo.parseCoverProps(epNow);
          const coverAsset = this.ctx.artifactsRepo.getCurrent(episodeId, 'assets', 'cover');
          if (curCover && coverAsset && this.ctx.storage.exists(coverAsset.storageKey)) {
            this.ctx.episodesRepo.saveCoverProps(episodeId, {
              ...curCover,
              rawImageKey: coverAsset.storageKey,
            });
          }
          this.setState(episodeId, { active: true, stage: 'render_cover', startedAt });
          await this.queue.enqueueAndWait({ episodeId, type: 'render_cover', force: true });
        } else {
          this.setState(episodeId, { active: true, stage: 'render_video', startedAt });
          await this.queue.enqueueAndWait({ episodeId, type: 'render_video', force: true });
        }

        if (this.isCancelled(episodeId)) return;

        this.setState(episodeId, { active: true, stage: 'qa', startedAt });
        await runEpisodeQa(this.ctx, episodeId, this.toMediaUrl);

        if (this.isCancelled(episodeId)) return;

        this.setState(episodeId, { active: true, stage: 'package', startedAt });
        await buildEpisodePackage(this.ctx, episodeId, {});

        if (this.isCancelled(episodeId)) return;

        this.setState(episodeId, {
          active: false,
          stage: 'done',
          startedAt,
          finishedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (this.isCancelled(episodeId)) return;
        if (err instanceof FlowAuthOrCreditError) {
          this.setState(episodeId, {
            active: true,
            stage: 'paused_for_flow',
            startedAt,
            lastError: err.message,
          });
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        this.setState(episodeId, {
          active: false,
          stage: 'failed',
          startedAt,
          finishedAt: new Date().toISOString(),
          lastError: msg,
        });
      }
    });
  }
}
