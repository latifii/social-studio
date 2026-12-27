import fs from 'node:fs';
import path from 'node:path';
import { and, eq, isNull, or } from 'drizzle-orm';
import { FlowAuthOrCreditError, probeAudioDurationMs } from '@studio/providers';
import { characters } from '../db/schema.js';
import {
  BrandProfile,
  CaptionWord,
  CaptionWordSchema,
  CoverProps,
  EpisodeBrief,
  PipelineStage,
  PipelineState,
  Script,
  Shot,
} from '@studio/schema';
import { z } from 'zod';
import { MediaGate } from '../media/media-gate.js';
import { StudioContext } from '../queue/job-queue.js';
import { JobQueue } from '../queue/job-queue.js';
import { buildEpisodePackage } from './package.service.js';
import { requireQuality, runEpisodeQa } from './qa.service.js';

import { balance, checkBudget, estimateShot, memory } from './brand-memory.js';
import { assertEditable, markReview } from './storyboard.js';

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
    characterAssetRefs?: string[];
  }): Promise<Shot[]> {
    const { episodeId, script, brand, brief, coverProps, narrationDurationMs, captions, characterAssetRefs } = params;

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
    // Use pre-synced Google Flow character asset refs ('asset:<name>') selectively per scene
    // so Flow NEVER forces all characters into every single shot.
    let charEntries: Array<{ slug: string; name: string; assetRef: string }> = [];
    if (this.ctx.db) {
      const episodeRow = this.ctx.episodesRepo.getById(episodeId);
      if (episodeRow) {
        const charRows = this.ctx.db
          .select()
          .from(characters)
          .where(
            and(
              eq(characters.brandId, episodeRow.brandId),
              or(isNull(characters.episodeId), eq(characters.episodeId, episodeId))
            )
          )
          .all();
        charEntries = charRows
          .map((c) => {
            const slug = c.flowAssetTitle.trim();
            return { slug, name: c.name.trim(), assetRef: `asset:${slug}` };
          })
          .filter((c) => Boolean(c.slug));
      }
    }
    if (charEntries.length === 0 && characterAssetRefs && characterAssetRefs.length > 0) {
      charEntries = characterAssetRefs.map((ref) => {
        const slug = ref.replace(/^asset:/i, '').trim();
        return { slug, name: slug, assetRef: ref };
      });
    } else if (characterAssetRefs && characterAssetRefs.length > 0) {
      // Prefer exact assetRef strings returned by ensureEpisodeCharactersInFlow
      const refByLower = new Map(
        characterAssetRefs.map((ref) => [ref.replace(/^asset:/i, '').trim().toLowerCase(), ref])
      );
      charEntries = charEntries.map((entry) => ({
        ...entry,
        assetRef: refByLower.get(entry.slug.toLowerCase()) ?? entry.assetRef,
      }));
    }

    const resolveSceneCharRefs = (
      explicitCharacters: string[] | undefined,
      promptText: string,
      actionText?: string
    ): string[] => {
      if (charEntries.length === 0) return [];

      // Explicit per-scene casting (including [] = intentionally 0 characters!)
      if (Array.isArray(explicitCharacters)) {
        if (explicitCharacters.length === 0) return [];
        const matched: string[] = [];
        for (const requested of explicitCharacters) {
          const needle = requested.replace(/^asset:/i, '').trim().toLowerCase();
          if (!needle) continue;
          const found = charEntries.find(
            (c) =>
              c.slug.toLowerCase() === needle ||
              c.name.toLowerCase() === needle ||
              c.slug.toLowerCase().replace(/^char_/, '') === needle
          );
          if (found) matched.push(found.assetRef);
        }
        return [...new Set(matched)].slice(0, 2);
      }

      // Legacy fallback when decoupage.characters is omitted:
      // only attach characters that are actually referenced in the prompt or action
      const haystack = `${promptText} ${actionText ?? ''}`.toLowerCase();
      const matched: string[] = [];
      for (const entry of charEntries) {
        const slugLow = entry.slug.toLowerCase();
        const shortSlug = slugLow.replace(/^char_/, '').replace(/_/g, ' ').trim();
        const nameLow = entry.name.toLowerCase();
        if (
          (slugLow && haystack.includes(slugLow)) ||
          (shortSlug.length >= 3 && haystack.includes(shortSlug)) ||
          (nameLow.length >= 2 && haystack.includes(nameLow))
        ) {
          matched.push(entry.assetRef);
        }
      }
      return [...new Set(matched)].slice(0, 2);
    };

    const briefRefKeys = (brief?.sourceImageKeys ?? []).filter((k) => this.ctx.storage.exists(k));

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

      const sceneCharRefs = resolveSceneCharRefs(
        scene.decoupage?.characters,
        prompt,
        scene.decoupage?.action
      );
      const sceneRefKeys = [...new Set([...sceneCharRefs, ...briefRefKeys])].slice(0, 3);

      if (scene.kind === 'clip') {
        shots.push({
          shotKey: scene.shotKey,
          type: 'video',
          prompt,
          aspectRatio: '9:16',
          durationSec,
          ...(sceneRefKeys.length > 0 ? { referenceAssetKeys: sceneRefKeys } : {}),
        });
      } else {
        shots.push({
          shotKey: scene.shotKey,
          type: 'image',
          prompt,
          aspectRatio: '9:16',
          ...(sceneRefKeys.length > 0 ? { referenceAssetKeys: sceneRefKeys } : {}),
        });
      }
    }

    // Add raw cover image shot if coverProps exists and no raw image exists on disk yet
    const existingCoverAsset = this.ctx.artifactsRepo.getCurrent(episodeId, 'assets', 'cover');
    const hasCoverFile =
      (coverProps?.rawImageKey && this.ctx.storage.exists(coverProps.rawImageKey)) ||
      (existingCoverAsset && this.ctx.storage.exists(existingCoverAsset.storageKey));

    if (coverProps && !hasCoverFile) {
      const coverPrompt = coverProps.rawImagePrompt?.trim() || brand.media.coverStylePrompt;
      const coverCharRefs = resolveSceneCharRefs(coverProps.characters, coverPrompt);
      const coverRefKeys = [...new Set([...coverCharRefs, ...briefRefKeys])].slice(0, 3);
      shots.push({
        shotKey: 'cover',
        type: 'image',
        prompt: coverPrompt,
        aspectRatio: '9:16',
        ...(coverRefKeys.length > 0 ? { referenceAssetKeys: coverRefKeys } : {}),
      });
    }

    return shots;
  }

  /**
   * Ensure each brand/episode character is created ONCE in Google Flow's Characters section
   * (via flow_characters + flow_character) and return 'asset:<name>' references for scenes.
   */
  private async ensureEpisodeCharactersInFlow(
    episodeId: string,
    brandId: string,
    brandSlug: string,
    brandProfile: BrandProfile
  ): Promise<string[]> {
    if (!this.ctx.db || !this.ctx.flowMcpManager) return [];

    const charRows = this.ctx.db
      .select()
      .from(characters)
      .where(
        and(
          eq(characters.brandId, brandId),
          or(isNull(characters.episodeId), eq(characters.episodeId, episodeId))
        )
      )
      .all();

    if (charRows.length === 0) return [];

    const provider = await this.ctx.flowMcpManager.getProvider();
    const assetRefs: string[] = [];

    for (const c of charRows) {
      const cleanName = c.flowAssetTitle.trim().slice(0, 60);
      if (!cleanName) continue;

      if (!provider.ensureCharacter) {
        assetRefs.push(`asset:${cleanName}`);
        continue;
      }

      const hasLocalImage = Boolean(
        c.referenceImageKey && this.ctx.storage.exists(c.referenceImageKey)
      );
      const lookText = [c.description, c.defaultOutfit ? `Wearing: ${c.defaultOutfit}` : '']
        .filter(Boolean)
        .join('. ');
      const describeText = [
        lookText || c.name,
        brandProfile.media.videoStylePrompt ? `Style: ${brandProfile.media.videoStylePrompt}` : '',
      ]
        .filter(Boolean)
        .join('. ');

      const ensured = await provider.ensureCharacter({
        name: cleanName,
        ...(hasLocalImage && c.referenceImageKey
          ? {
              image: this.ctx.storage.resolveKey(c.referenceImageKey),
              look: lookText || undefined,
            }
          : {
              describe: describeText,
              aspectRatio: '3:4',
            }),
      });

      // If Flow generated a portrait and we don't have a local preview yet, save it for the UI
      if (!hasLocalImage && ensured.localFilePath && fs.existsSync(ensured.localFilePath)) {
        try {
          const ext = path.extname(ensured.localFilePath).toLowerCase() || '.png';
          const key = `brands/${brandSlug}/characters/${c.id}${ext}`;
          const meta = await this.ctx.storage.putBuffer(key, fs.readFileSync(ensured.localFilePath));
          this.ctx.db
            .update(characters)
            .set({ referenceImageKey: meta.storageKey, updatedAt: new Date() })
            .where(eq(characters.id, c.id))
            .run();
        } catch {
          // Non-fatal: character is already registered in Flow
        }
      }

      assetRefs.push(ensured.assetRef);
    }

    return assetRefs;
  }

  public async estimate(episodeId: string) {
    const episode = this.ctx.episodesRepo.getById(episodeId);
    if (!episode) throw new HttpStatusError(404, 'Episode not found');
    const brand = this.ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId)!;
    const script = this.ctx.episodesRepo.parseScript(episode);
    const audio = this.ctx.artifactsRepo.getCurrent(episodeId, 'audio');
    const timestamps = this.ctx.artifactsRepo.getCurrent(episodeId, 'timestamps');
    const aligned = this.ctx.stepsRepo.listByEpisode(episodeId)
      .some(step => step.step === 'timestamps' && step.status === 'done');
    const captions = aligned && timestamps && this.ctx.storage.exists(timestamps.storageKey)
      ? z.array(CaptionWordSchema).parse(JSON.parse((await this.ctx.storage.readBuffer(timestamps.storageKey)).toString()))
      : [];
    const brief = this.ctx.episodesRepo.parseBrief(episode);
    const shots = script && episode.scriptApproved ? await this.buildLockedShots({
      episodeId, script, brand: brand.profile, captions,
      brief,
      coverProps: this.ctx.episodesRepo.parseCoverProps(episode),
      narrationDurationMs: audio?.durationMs ?? (brief?.targetDurationSec ?? brand.profile.contentRules.targetDurationSec) * 1000,
    }) : [];
    const preview = shots.length ? await this.mediaGate.requestMedia(episodeId, shots, { preview: true }) : null;
    const planned = preview?.planned ?? [];
    const { imageRate, videoRate } = memory(this.ctx, brand.id);
    return {
      ...balance(this.ctx, episodeId), imageRate, videoRate, planned,
      cached: preview?.cachedShots ?? [], approximate: !captions.length,
      estimate: planned.reduce((sum, item) => sum + item.credits, 0),
    };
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

    // Sync characters ONCE into Google Flow's Characters section before building scene shots
    const characterAssetRefs = await this.ensureEpisodeCharactersInFlow(
      episodeId,
      episode.brandId,
      brand.slug,
      brand.profile
    );

    return this.buildLockedShots({
      episodeId,
      script,
      brand: brand.profile,
      brief,
      coverProps,
      narrationDurationMs,
      captions,
      characterAssetRefs,
    });
  }

  private cancelQueuedMediaJobs(episodeId: string): void {
    const queuedMedia = this.ctx.jobsRepo
      .list(episodeId)
      .filter((j) => j.type === 'media_gen' && j.status === 'queued');
    for (const j of queuedMedia) {
      this.queue.cancelJob(j.id);
    }
  }

  private handleRunError(
    episodeId: string,
    startedAt: string,
    failedStage: PipelineStage,
    err: unknown
  ): void {
    if (this.isCancelled(episodeId)) return;
    if (err instanceof FlowAuthOrCreditError) {
      this.setState(episodeId, {
        active: true,
        stage: 'paused_for_flow',
        failedStage,
        startedAt,
        lastError: err.message,
      });
      return;
    }
    // Stop remaining queued media jobs so they don't run orphaned after failure;
    // clicking "ادامه از جای خطا" will re-queue only the missing shots.
    if (failedStage === 'media_gen') {
      this.cancelQueuedMediaJobs(episodeId);
    }
    const msg = err instanceof Error ? err.message : String(err);
    this.setState(episodeId, {
      active: false,
      stage: 'failed',
      failedStage,
      startedAt,
      finishedAt: new Date().toISOString(),
      lastError: msg,
    });
  }

  private async continueAfterMedia(
    episodeId: string,
    startedAt: string,
    options: { skipVideoIfCoverOnly?: boolean; onStage?: (s: PipelineStage) => void } = {}
  ): Promise<void> {
    if (this.isCancelled(episodeId)) return;

    if (this.ctx.settingsRepo.get('review:' + episodeId, false)) {
      this.ctx.stepsRepo.markDependentStepsStale(episodeId, ['video', 'cover', 'package']);
      this.setState(episodeId, { active: false, stage: 'storyboard', startedAt });
      return;
    }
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
        options.onStage?.('render_cover');
        this.setState(episodeId, { active: true, stage: 'render_cover', startedAt });
        await this.queue.enqueueAndWait({ episodeId, type: 'render_cover' });
      }
    }

    if (this.isCancelled(episodeId)) return;

    if (!options.skipVideoIfCoverOnly) {
      options.onStage?.('render_video');
      this.setState(episodeId, { active: true, stage: 'render_video', startedAt });
      await this.queue.enqueueAndWait({ episodeId, type: 'render_video' });
    }

    if (this.isCancelled(episodeId)) return;

    options.onStage?.('qa');
    this.setState(episodeId, { active: true, stage: 'qa', startedAt });
    const report = requireQuality(this.ctx, episodeId, await runEpisodeQa(this.ctx, episodeId, this.toMediaUrl));

    if (this.isCancelled(episodeId)) return;

    options.onStage?.('package');
    this.setState(episodeId, { active: true, stage: 'package', startedAt });
    await buildEpisodePackage(this.ctx, episodeId, { report });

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

  public renderStoryboard(episodeId: string): PipelineState {
    const ep = this.assertGatesPassed(episodeId);
    assertEditable(this.ctx, episodeId, '');
    const script = this.ctx.episodesRepo.parseScript(ep);
    const required = script?.scenes.filter(s => s.kind === 'clip' || s.kind === 'still') ?? [];
    for (const scene of required) {
      const file = this.ctx.artifactsRepo.getCurrent(episodeId, 'assets', scene.shotKey);
      if (!file || !this.ctx.storage.exists(file.storageKey) ||
          !file.mimeType.startsWith(scene.kind === 'clip' ? 'video/' : 'image/')) {
        throw new HttpStatusError(409, 'رسانهٔ صحنه کامل نیست ' + scene.id);
      }
    }
    const startedAt = new Date().toISOString();
    this.ctx.settingsRepo.set('reviewShot:' + episodeId, null);
    this.ctx.settingsRepo.set('review:' + episodeId, false);
    return this.launchRun(episodeId, async () => {
      let stage: PipelineStage = 'render_cover';
      try {
        await this.continueAfterMedia(episodeId, startedAt, { onStage: s => { stage = s; } });
      } catch (error) {
        this.handleRunError(episodeId, startedAt, stage, error);
      }
    });
  }

  public start(episodeId: string, review = false): PipelineState {
    if (this.activeRuns.has(episodeId)) throw new HttpStatusError(409, 'Pipeline busy');
    this.assertGatesPassed(episodeId);
    this.ctx.settingsRepo.set('reviewShot:' + episodeId, null);
    this.ctx.settingsRepo.set('review:' + episodeId, review);
    const startedAt = new Date().toISOString();
    this.setState(episodeId, { active: true, stage: 'align', startedAt });

    return this.launchRun(episodeId, async () => {
      let currentStage: PipelineStage = 'align';
      try {
        if (this.isCancelled(episodeId)) return;
        const shots = await this.runAlignAndBuildShots(episodeId);

        if (this.isCancelled(episodeId)) return;
        if (shots.length > 0) {
          currentStage = 'media_gen';
          this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });
          const reqRes = await this.mediaGate.requestMedia(episodeId, shots);
          if (reqRes.createdJobs.length > 0) {
            if (reqRes.mode !== 'direct-mcp') {
              this.setState(episodeId, {
                active: true,
                stage: 'paused_for_flow',
                failedStage: 'media_gen',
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

        await this.continueAfterMedia(episodeId, startedAt, {
          onStage: (s) => {
            currentStage = s;
          },
        });
      } catch (err) {
        this.handleRunError(episodeId, startedAt, currentStage, err);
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

    const initialStage: PipelineStage =
      prev.failedStage && prev.failedStage !== 'failed' && prev.failedStage !== 'idle'
        ? prev.failedStage
        : 'media_gen';
    this.setState(episodeId, { active: true, stage: initialStage, startedAt });

    return this.launchRun(episodeId, async () => {
      let currentStage: PipelineStage = initialStage;
      try {
        const steps = this.ctx.stepsRepo.listByEpisode(episodeId);
        const tsStep = steps.find((s) => s.step === 'timestamps');
        const tsArt = this.ctx.artifactsRepo.getCurrent(episodeId, 'timestamps');
        const epNow = this.ctx.episodesRepo.getById(episodeId)!;
        const existingSavedShots: Shot[] = epNow.shotsJson ? JSON.parse(epNow.shotsJson) : [];

        if (
          !tsArt ||
          !this.ctx.storage.exists(tsArt.storageKey) ||
          tsStep?.status === 'stale' ||
          tsStep?.status === 'failed' ||
          existingSavedShots.length === 0
        ) {
          currentStage = 'align';
          this.setState(episodeId, { active: true, stage: 'align', startedAt });
          const shots = await this.runAlignAndBuildShots(episodeId);
          if (shots.length > 0) {
            currentStage = 'media_gen';
            this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });
            const reqRes = await this.mediaGate.requestMedia(episodeId, shots);
            if (reqRes.createdJobs.length > 0) {
              if (reqRes.mode !== 'direct-mcp') {
                this.setState(episodeId, {
                  active: true,
                  stage: 'paused_for_flow',
                  failedStage: 'media_gen',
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
          // Ensure all brand/episode characters exist in Google Flow before resuming media_gen
          // (e.g. if an earlier character creation failed or the Flow project changed).
          const brand = this.ctx.brandsRepo.getByIdAndVersion(epNow.brandId, epNow.brandVersionId);
          if (brand) {
            currentStage = 'media_gen';
            this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });
            await this.ensureEpisodeCharactersInFlow(
              episodeId,
              epNow.brandId,
              brand.slug,
              brand.profile
            );
          }

          // Wait for any already queued/running media_gen jobs first
          const pendingMediaJobs = this.ctx.jobsRepo
            .list(episodeId)
            .filter((j) => j.type === 'media_gen' && (j.status === 'queued' || j.status === 'running'))
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

          if (pendingMediaJobs.length > 0) {
            currentStage = 'media_gen';
            this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });
            if (!this.ctx.flowMcpManager?.isConfigured()) {
              this.setState(episodeId, {
                active: true,
                stage: 'paused_for_flow',
                failedStage: 'media_gen',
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

          const reviewShot = this.ctx.settingsRepo.get<string | null>('reviewShot:' + episodeId, null);
          if (reviewShot) {
            if (!this.isCancelled(episodeId)) markReview(this.ctx, episodeId, reviewShot);
            return;
          }

          // Ensure any remaining unbuilt/failed shots in shotsJson are requested & completed
          // (all already-completed shots are skipped automatically via inputHash cache)
          const reqRes = await this.mediaGate.requestMedia(episodeId, existingSavedShots);
          if (reqRes.createdJobs.length > 0) {
            currentStage = 'media_gen';
            this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });
            if (reqRes.mode !== 'direct-mcp') {
              this.setState(episodeId, {
                active: true,
                stage: 'paused_for_flow',
                failedStage: 'media_gen',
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

        await this.continueAfterMedia(episodeId, startedAt, {
          onStage: (s) => {
            currentStage = s;
          },
        });
      } catch (err) {
        this.handleRunError(episodeId, startedAt, currentStage, err);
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

  public regenerateSingleShot(episodeId: string, shotKey: string, review = false): PipelineState {
    assertEditable(this.ctx, episodeId, shotKey);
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
    checkBudget(this.ctx, episodeId, estimateShot(targetShot, memory(this.ctx, brand.id)));
    this.ctx.settingsRepo.set('reviewShot:' + episodeId, review ? shotKey : null);
    this.ctx.settingsRepo.set('review:' + episodeId, review);
    this.setState(episodeId, { active: true, stage: 'media_gen', startedAt });

    return this.launchRun(episodeId, async () => {
      let currentStage: PipelineStage = 'media_gen';
      try {
        await this.ensureEpisodeCharactersInFlow(
          episodeId,
          episode.brandId,
          brand.slug,
          brand.profile
        );
        const reqRes = await this.mediaGate.requestMedia(episodeId, allShots, {
          forceShotKeys: [shotKey],
        });
        const targetJobs = reqRes.createdJobs.filter((c) => c.shot.shotKey === shotKey);
        if (targetJobs.length > 0) {
          if (reqRes.mode !== 'direct-mcp') {
            this.setState(episodeId, {
              active: true,
              stage: 'paused_for_flow',
              failedStage: 'media_gen',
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

        if (review) {
          markReview(this.ctx, episodeId, shotKey);
          return;
        }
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
          currentStage = 'render_cover';
          this.setState(episodeId, { active: true, stage: 'render_cover', startedAt });
          await this.queue.enqueueAndWait({ episodeId, type: 'render_cover', force: true });
        } else {
          currentStage = 'render_video';
          this.setState(episodeId, { active: true, stage: 'render_video', startedAt });
          await this.queue.enqueueAndWait({ episodeId, type: 'render_video', force: true });
        }

        if (this.isCancelled(episodeId)) return;

        currentStage = 'qa';
        this.setState(episodeId, { active: true, stage: 'qa', startedAt });
        const report = requireQuality(this.ctx, episodeId, await runEpisodeQa(this.ctx, episodeId, this.toMediaUrl));

        if (this.isCancelled(episodeId)) return;

        currentStage = 'package';
        this.setState(episodeId, { active: true, stage: 'package', startedAt });
        await buildEpisodePackage(this.ctx, episodeId, { report });

        if (this.isCancelled(episodeId)) return;

        this.setState(episodeId, {
          active: false,
          stage: 'done',
          startedAt,
          finishedAt: new Date().toISOString(),
        });
      } catch (err) {
        this.handleRunError(episodeId, startedAt, currentStage, err);
      }
    });
  }
}
