import { shotControl } from '../services/storyboard.js';
import path from 'node:path';
import {
  Shot,
  ShotsListSchema,
  computeAssetInputHash,
  resolveEffectiveMaxCredits,
} from '@studio/schema';
import { inspectMedia } from './probe.js';
import { StudioContext } from '../queue/job-queue.js';
import { JobRow } from '../repositories/jobs.repo.js';
import { assertAllowedMediaImportPath, getAllowedMediaImportDirs } from '../security.js';

const MEDIA_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export interface FlowGateStatus {
  mode: 'direct-mcp' | 'agent-bridge';
  activeFlowAccountLabel: string;
  mediaQueuePaused: boolean;
  connected: boolean;
  creditsRemaining: number | null;
  message?: string;
  updatedAt?: string;
  needsReviewCount: number;
}

class HttpStatusError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'HttpStatusError';
  }
}

export class MediaGate {
  constructor(private readonly ctx: StudioContext) {}

  public getFlowStatus(): FlowGateStatus {
    const activeFlowAccountLabel = this.ctx.settingsRepo.get<string>(
      'activeFlowAccountLabel',
      'flow-1'
    );
    const mediaQueuePaused = this.ctx.settingsRepo.get<boolean>('mediaQueuePaused', false);
    const lastSync = this.ctx.settingsRepo.get<{
      connected?: boolean;
      creditsRemaining?: number | null;
      message?: string;
      updatedAt?: string;
    }>('lastFlowStatus', {});

    const needsReviewCount = this.ctx.jobsRepo
      .list()
      .filter((j) => j.type === 'media_gen' && j.status === 'needs_review').length;

    return {
      mode:
        this.ctx.flowMcpManager?.isConfigured() || process.env.FLOW_MCP_COMMAND?.trim()
          ? 'direct-mcp'
          : 'agent-bridge',
      activeFlowAccountLabel,
      mediaQueuePaused,
      connected: Boolean(lastSync.connected ?? true),
      creditsRemaining:
        typeof lastSync.creditsRemaining === 'number' ? lastSync.creditsRemaining : null,
      message: lastSync.message,
      updatedAt: lastSync.updatedAt,
      needsReviewCount,
    };
  }

  public syncFlowStatus(input: {
    connected: boolean;
    creditsRemaining?: number | null;
    message?: string;
  }): FlowGateStatus {
    this.ctx.settingsRepo.set('lastFlowStatus', {
      connected: input.connected,
      creditsRemaining: input.creditsRemaining ?? null,
      message: input.message,
      updatedAt: new Date().toISOString(),
    });
    const status = this.getFlowStatus();
    this.ctx.eventBus?.emit({ type: 'flow:updated', status });
    return status;
  }

  public accountSwitched(input: {
    accountLabel: string;
    resumeNeedsReview?: boolean;
    creditsRemaining?: number | null;
  }): { status: FlowGateStatus; resumedJobs: number } {
    const cleanLabel = input.accountLabel.trim();
    if (!cleanLabel) {
      throw new HttpStatusError(400, 'accountLabel cannot be empty');
    }
    this.ctx.settingsRepo.set('activeFlowAccountLabel', cleanLabel);
    this.ctx.settingsRepo.set('mediaQueuePaused', false);
    if (input.creditsRemaining !== undefined) {
      this.ctx.settingsRepo.set('lastFlowStatus', {
        connected: true,
        creditsRemaining: input.creditsRemaining,
        message: `Account switched to ${cleanLabel}`,
        updatedAt: new Date().toISOString(),
      });
    }

    let resumedJobs = 0;
    if (input.resumeNeedsReview !== false) {
      resumedJobs = this.ctx.jobsRepo.resumeNeedsReviewMediaJobs(cleanLabel);
    }

    const status = this.getFlowStatus();
    this.ctx.eventBus?.emit({ type: 'flow:updated', status });
    return { status, resumedJobs };
  }

  public async requestMedia(
    episodeId: string,
    shotsRaw: unknown,
    options?: { forceShotKeys?: string[] }
  ): Promise<{
    mode: 'direct-mcp' | 'agent-bridge';
    accountLabel: string;
    createdJobs: Array<{
      job: JobRow;
      shot: Shot;
      resolvedPrompt: string;
      maxCredits: number;
    }>;
    cachedShots: string[];
  }> {
    const episode = this.ctx.episodesRepo.getById(episodeId);
    if (!episode) throw new HttpStatusError(404, `Episode "${episodeId}" not found`);

    if (!episode.scriptApproved) {
      throw new HttpStatusError(
        409,
        'Scenario must be approved by human operator before requesting media generation'
      );
    }

    const flowStatus = this.getFlowStatus();
    if (flowStatus.mediaQueuePaused) {
      throw new HttpStatusError(
        409,
        'Media queue is paused (Flow account out of credits). Switch account in browser and resume first.'
      );
    }

    const brand = this.ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
    if (!brand) throw new HttpStatusError(404, `Brand version "${episode.brandVersionId}" not found`);

    const shots = ShotsListSchema.parse(shotsRaw).map(shot => {
      const control = shotControl(this.ctx, episodeId, shot.shotKey);
      return control.prompt ? { ...shot, prompt: control.prompt } : shot;
    });
    const previous: Shot[] = JSON.parse(episode.shotsJson || '[]');
    const keep = previous.filter(s =>
      (s.shotKey === 'cover' || shotControl(this.ctx, episodeId, s.shotKey).locked) &&
      !shots.some(next => next.shotKey === s.shotKey));
    this.ctx.episodesRepo.saveShots(episode.id, [...shots, ...keep]);

    // Compute sha256 of brand reference assets once
    const refSha256s: string[] = [];
    for (const refKey of brand.profile.media.referenceAssetKeys) {
      if (this.ctx.storage.exists(refKey)) {
        const meta = await this.ctx.storage.stat(refKey);
        refSha256s.push(meta.sha256);
      }
    }

    const createdJobs: Array<{
      job: JobRow;
      shot: Shot;
      resolvedPrompt: string;
      maxCredits: number;
    }> = [];
    const cachedShots: string[] = [];

    const forceSet = new Set(options?.forceShotKeys ?? []);
    const existingActiveMediaJobs = this.ctx.jobsRepo
      .list(episode.id)
      .filter((j) => j.type === 'media_gen' && (j.status === 'queued' || j.status === 'running'));
    const activeJobByShotKey = new Map<string, JobRow>();
    for (const j of existingActiveMediaJobs) {
      if (!j.payloadJson) continue;
      try {
        const p = JSON.parse(j.payloadJson) as { shot?: Shot };
        if (p.shot?.shotKey && !activeJobByShotKey.has(p.shot.shotKey)) {
          activeJobByShotKey.set(p.shot.shotKey, j);
        }
      } catch {
        // ignore malformed payload
      }
    }

    for (const shot of shots) {
      if (options?.forceShotKeys?.length && !forceSet.has(shot.shotKey)) continue;
      if (shotControl(this.ctx, episodeId, shot.shotKey).locked) {
        const current = this.ctx.artifactsRepo.getCurrent(episodeId, 'assets', shot.shotKey);
        if (!current || !this.ctx.storage.exists(current.storageKey) ||
            !current.mimeType.startsWith(shot.type + '/') || forceSet.has(shot.shotKey)) {
          throw new HttpStatusError(409, 'ابتدا قفل شات را باز کنید.');
        }
        cachedShots.push(shot.shotKey);
        continue;
      }
      const stylePrompt =
        shot.type === 'image'
          ? brand.profile.media.coverStylePrompt
          : brand.profile.media.videoStylePrompt;
      const resolvedPrompt = `${shot.prompt.trim()}, ${stylePrompt.trim()}`;
      const providerId =
        shot.type === 'image'
          ? brand.profile.media.imageProvider
          : brand.profile.media.videoProvider;

      const shotRefs = [...refSha256s];
      for (const rk of shot.referenceAssetKeys ?? []) {
        if (rk.startsWith('asset:')) {
          shotRefs.push(rk);
        } else if (this.ctx.storage.exists(rk)) {
          shotRefs.push((await this.ctx.storage.stat(rk)).sha256);
        }
      }

      const inputHash = computeAssetInputHash({
        shot,
        stylePrompt,
        referenceSha256s: shotRefs,
        provider: providerId,
      });

      const stepName = shot.shotKey === 'cover' ? 'cover' : 'assets';
      const existing =
        stepName === 'cover'
          ? this.ctx.artifactsRepo.getCurrent(episode.id, 'assets', 'cover')
          : this.ctx.artifactsRepo.getCurrent(episode.id, 'assets', shot.shotKey);

      if (
        !forceSet.has(shot.shotKey) &&
        existing &&
        existing.inputHash === inputHash &&
        this.ctx.storage.exists(existing.storageKey)
      ) {
        cachedShots.push(shot.shotKey);
        continue;
      }

      const maxCredits = resolveEffectiveMaxCredits(shot, brand.profile);
      const existingPending = !forceSet.has(shot.shotKey)
        ? activeJobByShotKey.get(shot.shotKey)
        : undefined;
      if (existingPending && existingPending.inputHash === inputHash) {
        createdJobs.push({ job: existingPending, shot, resolvedPrompt, maxCredits });
        continue;
      }

      const job = this.ctx.jobsRepo.createJob({
        episodeId: episode.id,
        type: 'media_gen',
        inputHash,
        provider: providerId,
        accountLabel: flowStatus.activeFlowAccountLabel,
        payload: {
          shot,
          resolvedPrompt,
          maxCredits,
          force: forceSet.has(shot.shotKey),
        },
      });
      this.ctx.eventBus?.emit({ type: 'job:updated', job });
      createdJobs.push({ job, shot, resolvedPrompt, maxCredits });
    }

    if (createdJobs.length > 0) {
      this.ctx.stepsRepo.markStep(episode.id, 'assets', 'running', null, null);
      this.ctx.eventBus?.emit({ type: 'episode:updated', episodeId: episode.id, step: 'assets' });
    } else if (cachedShots.length === shots.length) {
      this.ctx.stepsRepo.markStep(episode.id, 'assets', 'done', null, null);
      this.ctx.eventBus?.emit({ type: 'episode:updated', episodeId: episode.id, step: 'assets' });
    }

    return {
      mode: flowStatus.mode,
      accountLabel: flowStatus.activeFlowAccountLabel,
      createdJobs,
      cachedShots,
    };
  }

  public async registerMedia(
    jobId: string,
    input: {
      filePath: string;
      externalJobId?: string;
      creditsSpent?: number;
      accountLabel?: string;
    }
  ) {
    const job = this.ctx.jobsRepo.getById(jobId);
    if (!job) throw new HttpStatusError(404, `Job "${jobId}" not found`);
    if (job.type !== 'media_gen') {
      throw new HttpStatusError(400, `Job "${jobId}" is type "${job.type}", expected "media_gen"`);
    }

    const episode = this.ctx.episodesRepo.getById(job.episodeId);
    if (!episode) throw new HttpStatusError(404, `Episode "${job.episodeId}" not found`);

    const brand = this.ctx.brandsRepo.getById(episode.brandId);
    if (!brand) throw new HttpStatusError(404, `Brand "${episode.brandId}" not found`);

    const allowedDirs = getAllowedMediaImportDirs(this.ctx.paths.dataDir);
    const realFile = assertAllowedMediaImportPath(input.filePath, allowedDirs);

    const ext = path.extname(realFile).toLowerCase();
    const mimeType = MEDIA_MIME_BY_EXT[ext];
    if (!mimeType) {
      throw new HttpStatusError(400, `Unsupported media extension "${ext}"`);
    }

    const payload = job.payloadJson
      ? (JSON.parse(job.payloadJson) as { shot?: Shot })
      : {};
    const shotKey = payload.shot?.shotKey ?? `shot-${job.id.slice(0, 6)}`;
    const asciiBase = path.basename(realFile).replace(/[^a-zA-Z0-9._-]/g, '-');
    const storageKey = `brands/${brand.slug}/episodes/${episode.slug}/assets/${shotKey}/${job.id}-${asciiBase}`;

    const checkJob = () => {
      if (shotControl(this.ctx, job.episodeId, shotKey).locked) throw new HttpStatusError(409, 'Shot locked');
      const current = this.ctx.jobsRepo.getById(jobId);
      if (!current || !['queued', 'needs_review'].includes(current.status)) {
        throw new HttpStatusError(409, 'Job is no longer awaiting media');
      }
    };
    checkJob();
    const expected = payload.shot?.type ?? (mimeType.startsWith('video/') ? 'video' : 'image');
    const durationMs = await inspectMedia(realFile, mimeType, expected).catch(() => {
      throw new HttpStatusError(400, 'Invalid media or unexpected file type');
    });
    checkJob();
    const meta = await this.ctx.storage.copyFromPath(storageKey, realFile);
    checkJob();

    const artifact = this.ctx.artifactsRepo.registerArtifact({
      episodeId: episode.id,
      step: 'assets',
      shotKey,
      storageKey: meta.storageKey,
      sha256: meta.sha256,
      mimeType,
      sizeBytes: meta.sizeBytes,
      durationMs,
      inputHash: job.inputHash,
      jobId: job.id,
    });

    const effectiveAccount =
      input.accountLabel?.trim() ||
      job.accountLabel ||
      this.getFlowStatus().activeFlowAccountLabel;

    this.ctx.costLedgerRepo.record({
      brandId: brand.id,
      episodeId: episode.id,
      jobId: job.id,
      provider: job.provider ?? 'flow-mcp',
      accountLabel: effectiveAccount,
      unitType: 'flow_credits',
      units: input.creditsSpent ?? 0,
    });

    if (input.externalJobId) {
      this.ctx.jobsRepo.updateExternalJobId(job.id, input.externalJobId);
    }
    const doneJob = this.ctx.jobsRepo.markDone(job.id);

    // If all planned shots now have current artifacts, mark assets step done
    const shots: Shot[] = episode.shotsJson ? JSON.parse(episode.shotsJson) : [];
    const currentAssets = this.ctx.artifactsRepo.listCurrentByStep(episode.id, 'assets');
    const availableKeys = new Set(currentAssets.map((a) => a.shotKey).filter(Boolean));
    if (shots.length === 0 || shots.every((s) => availableKeys.has(s.shotKey))) {
      this.ctx.stepsRepo.markStep(episode.id, 'assets', 'done', null, null);
    }

    this.ctx.eventBus?.emit({ type: 'job:updated', job: doneJob });
    this.ctx.eventBus?.emit({ type: 'episode:updated', episodeId: episode.id, step: 'assets' });

    return { job: doneJob, artifact };
  }

  public reportMediaReview(
    jobId: string,
    input: { reason: string; outOfCredits?: boolean; externalJobId?: string }
  ): { job: JobRow; flowStatus: FlowGateStatus } {
    const job = this.ctx.jobsRepo.getById(jobId);
    if (!job) throw new HttpStatusError(404, `Job "${jobId}" not found`);

    const updated = this.ctx.jobsRepo.markNeedsReview(jobId, input.reason, input.externalJobId);
    if (input.outOfCredits) {
      this.ctx.settingsRepo.set('mediaQueuePaused', true);
      this.ctx.stepsRepo.markStep(job.episodeId, 'assets', 'failed', null, input.reason);
    }

    const flowStatus = this.getFlowStatus();
    this.ctx.eventBus?.emit({ type: 'job:updated', job: updated });
    this.ctx.eventBus?.emit({ type: 'flow:updated', status: flowStatus });
    return { job: updated, flowStatus };
  }
}
