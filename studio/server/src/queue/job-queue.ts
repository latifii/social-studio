import { faceScans } from '../services/face-placement.js';
import { checkBudget, estimateShot, memory } from '../services/brand-memory.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALIGNMENT_VERSION,
  DEFAULT_TRANSCRIBE_MODEL,
  FlowAuthOrCreditError,
  GeminiScriptGenerator,
  GeminiTranscribeProvider,
  GeminiTtsProvider,
  NORMALIZER_VERSION,
  StorageAdapter,
  alignTranscriptToScript,
  normalizePersianForTts,
  probeAudioDurationMs,
} from '@studio/providers';
import {
  CaptionWord,
  CaptionWordSchema,
  EpisodeCaptionsSchema,
  Shot,
  buildVideoProps,
  computeAudioInputHash,
  computeCoverInputHash,
  computeTimestampsInputHash,
  computeVideoInputHash,
  resolveEffectiveMaxCredits,
} from '@studio/schema';
import { z } from 'zod';
import { StudioPaths } from '../config.js';
import type { StudioDb } from '../db/client.js';
import { StudioEventBus } from '../events.js';
import { AiProviderManager } from '../ai/ai-provider-manager.js';
import { FlowMcpManager } from '../media/flow-mcp-manager.js';
import {
  computeCoverTemplateHash,
  computeFontsHash,
  computeRemotionBundleSourceHash,
} from '../render/bundle-cache.js';
import { spawnRenderWorker } from '../render/manager.js';
import {
  ArtifactsRepository,
  BrandsRepository,
  CostLedgerRepository,
  EpisodeStepName,
  EpisodesRepository,
  JobRow,
  JobType,
  JobsRepository,
  SettingsRepository,
  StepsRepository,
} from '../repositories/index.js';
import { inspectMedia } from '../media/probe.js';
import { buildEpisodePackage } from '../services/package.service.js';

export interface StudioContext {
  paths: StudioPaths;
  storage: StorageAdapter;
  brandsRepo: BrandsRepository;
  episodesRepo: EpisodesRepository;
  stepsRepo: StepsRepository;
  artifactsRepo: ArtifactsRepository;
  jobsRepo: JobsRepository;
  costLedgerRepo: CostLedgerRepository;
  settingsRepo: SettingsRepository;
  db?: StudioDb;
  eventBus?: StudioEventBus;
  flowMcpManager?: FlowMcpManager;
  aiProviderManager?: AiProviderManager;
  scriptGenerator?: GeminiScriptGenerator;
}

const TONE_PRESET_PROMPTS: Record<string, string> = {
  energetic: 'Speak in Persian with an energetic, punchy, engaging short-form Reels delivery:',
  warm: 'Speak in Persian with a warm, calm, friendly storytelling rhythm:',
  analytical: 'Speak in Persian with a clear, confident, analytical documentary tone:',
  dramatic: 'Speak in Persian with a dramatic, suspenseful, high-retention voiceover tone:',
};

const MEDIA_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const CONCURRENCY_LIMITS: Record<'render' | 'media' | 'audio', number> = {
  render: 1,
  media: 1,
  audio: 2,
};

function getConcurrencyBucket(type: JobType): 'render' | 'media' | 'audio' {
  if (type === 'render_cover' || type === 'render_video' || type === 'package') return 'render';
  if (type === 'media_gen') return 'media';
  return 'audio';
}

function stepForJobType(type: JobType): EpisodeStepName {
  if (type === 'tts') return 'audio';
  if (type === 'align') return 'timestamps';
  if (type === 'media_gen') return 'assets';
  if (type === 'render_cover') return 'cover';
  if (type === 'render_video') return 'video';
  return 'package';
}

export class JobQueue {
  private activeByBucket: Record<'render' | 'media' | 'audio', number> = {
    render: 0,
    media: 0,
    audio: 0,
  };
  private activeCancels = new Map<string, () => void>();
  private waitResolvers = new Map<string, { resolve: (j: JobRow) => void; reject: (e: Error) => void }>();

  constructor(private readonly ctx: StudioContext) {}

  public recoverOnStartup() {
    const result = this.ctx.jobsRepo.recoverInterruptedOnStartup();
    // The pipeline waiter lived in the previous process. Include jobs already
    // marked for review on a previous restart, without submitting them again.
    for (const id of this.ctx.jobsRepo.mediaReviewEpisodes()) {
      const ep = this.ctx.episodesRepo.getById(id);
      if (!ep) continue;
      const state = this.ctx.episodesRepo.parsePipelineState(ep);
      if (!state.active || state.stage !== 'media_gen') continue;
      const lastError = 'سرور هنگام ساخت مدیا دوباره راه‌اندازی شد. پیش از ادامه، خروجی سفارش را در Flow بررسی کنید.';
      this.ctx.stepsRepo.markStep(id, 'assets', 'failed', null, lastError);
      this.ctx.episodesRepo.updatePipelineState(id, {
        ...state, active: false, stage: 'failed', failedStage: 'media_gen', lastError,
      });
    }
    void this.pump();
    return result;
  }

  public enqueue(params: {
    episodeId: string;
    type: JobType;
    force?: boolean;
    priority?: number;
  }): JobRow {
    if (params.type === 'tts') {
      const active = this.ctx.jobsRepo.list(params.episodeId)
        .find(j => j.type === 'tts' && (j.status === 'running' || j.status === 'queued'));
      if (active) return active;
    }
    const job = this.ctx.jobsRepo.createJob({
      episodeId: params.episodeId,
      type: params.type,
      priority: params.priority ?? 0,
      payload: { force: Boolean(params.force) },
    });
    this.ctx.eventBus?.emit({ type: 'job:updated', job });
    void this.pump();
    return job;
  }

  // The standalone CLI must never drain the server's pending queue.
  public async runStandalone(params: { episodeId: string; type: JobType; force: boolean }) {
    const job = this.ctx.jobsRepo.createJob({
      episodeId: params.episodeId, type: params.type, payload: { force: params.force },
    });
    await this.runSingle(job);
    const result = this.ctx.jobsRepo.getById(job.id);
    if (result?.status !== 'done') throw new Error(result?.error || 'Job did not complete');
    return result;
  }

  public async enqueueAndWait(params: {
    episodeId: string;
    type: JobType;
    force?: boolean;
  }): Promise<JobRow> {
    const job = this.enqueue(params);
    return this.waitForJob(job.id);
  }

  public waitForJob(jobId: string): Promise<JobRow> {
    return new Promise<JobRow>((resolve, reject) => {
      const current = this.ctx.jobsRepo.getById(jobId);
      if (current) {
        if (current.status === 'done') {
          resolve(current);
          return;
        }
        if (current.status === 'cancelled') {
          reject(new Error('Job cancelled'));
          return;
        }
        if (current.status === 'failed' || current.status === 'needs_review') {
          reject(new Error(current.error || 'Job failed'));
          return;
        }
      }
      this.waitResolvers.set(jobId, { resolve, reject });
      void this.pump();
    });
  }

  public cancelJob(jobId: string): JobRow | null {
    const row = this.ctx.jobsRepo.markCancelled(jobId);
    if (!row || row.status !== 'cancelled') return row;
    this.activeCancels.get(jobId)?.();
    const step = stepForJobType(row.type as JobType);
    const stillRunning = this.ctx.jobsRepo.list(row.episodeId)
      .some(other => other.type === row.type && other.status === 'running');
    const current = this.ctx.stepsRepo.listByEpisode(row.episodeId).find(s => s.step === step);
    if (!stillRunning && current?.status === 'running') {
      this.ctx.stepsRepo.markStep(row.episodeId, step, 'pending', null, 'Cancelled');
      this.ctx.eventBus?.emit({ type: 'episode:updated', episodeId: row.episodeId, step });
    }
    this.ctx.eventBus?.emit({ type: 'job:updated', job: row });
    const waiter = this.waitResolvers.get(jobId);
    if (waiter && row) {
      this.waitResolvers.delete(jobId);
      waiter.reject(new Error('Job cancelled'));
    }
    return row;
  }

  public async pump(): Promise<void> {
    const queued = this.ctx.jobsRepo.listQueued();
    const mediaQueuePaused = this.ctx.settingsRepo.get<boolean>('mediaQueuePaused', false);
    const flowConfigured = Boolean(
      this.ctx.flowMcpManager?.isConfigured() || process.env.FLOW_MCP_COMMAND?.trim()
    );

    for (const job of queued) {
      const type = job.type as JobType;
      // In Path B (agent-bridge) or when paused for Flow account switch, media_gen waits
      if (type === 'media_gen' && (!flowConfigured || mediaQueuePaused)) {
        continue;
      }
      const bucket = getConcurrencyBucket(type);
      if (this.activeByBucket[bucket] >= CONCURRENCY_LIMITS[bucket]) {
        continue;
      }
      this.activeByBucket[bucket]++;
      void this.runSingle(job).finally(() => {
        this.activeByBucket[bucket]--;
        void this.pump();
      });
    }
  }

  private async runSingle(job: JobRow): Promise<void> {
    const type = job.type as JobType;
    const step = stepForJobType(type);
    const payload = job.payloadJson ? (JSON.parse(job.payloadJson) as { force?: boolean }) : {};
    const force = Boolean(payload.force);

    const runningRow = this.ctx.jobsRepo.markRunning(job.id);
    if (!runningRow) return;
    this.ctx.eventBus?.emit({ type: 'job:updated', job: runningRow });
    this.ctx.stepsRepo.markStep(job.episodeId, step, 'running', null, null);
    this.ctx.eventBus?.emit({ type: 'episode:updated', episodeId: job.episodeId, step });

    try {
      const resultHash = await this.executeJob(job, force);
      this.assertRunning(job.id);
      const doneRow = this.ctx.jobsRepo.markDone(job.id);
      if (doneRow.status !== 'done') return;
      if (type === 'media_gen') {
        const episode = this.ctx.episodesRepo.getById(job.episodeId);
        const shots: Shot[] = episode?.shotsJson ? JSON.parse(episode.shotsJson) : [];
        const currentAssets = this.ctx.artifactsRepo.listCurrentByStep(job.episodeId, 'assets');
        const availableKeys = new Set(currentAssets.map((a) => a.shotKey).filter(Boolean));
        if (shots.length === 0 || shots.every((s) => availableKeys.has(s.shotKey))) {
          this.ctx.stepsRepo.markStep(job.episodeId, 'assets', 'done', resultHash, null);
        } else {
          this.ctx.stepsRepo.markStep(job.episodeId, 'assets', 'running', null, null);
        }
      } else {
        this.ctx.stepsRepo.markStep(job.episodeId, step, 'done', resultHash, null);
      }
      this.ctx.eventBus?.emit({ type: 'job:updated', job: doneRow });
      this.ctx.eventBus?.emit({ type: 'episode:updated', episodeId: job.episodeId, step });
      const waiter = this.waitResolvers.get(job.id);
      if (waiter) {
        this.waitResolvers.delete(job.id);
        waiter.resolve(doneRow);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const latest = this.ctx.jobsRepo.getById(job.id);
      if (latest?.status === 'cancelled') {
        const waiter = this.waitResolvers.get(job.id);
        this.waitResolvers.delete(job.id);
        waiter?.reject(new Error('Job cancelled'));
        return;
      }

      if (type === 'media_gen' && err instanceof FlowAuthOrCreditError) {
        this.ctx.jobsRepo.updateExternalJobId(job.id, null);
        const reviewRow = this.ctx.jobsRepo.markNeedsReview(job.id, message);
        this.ctx.settingsRepo.set('mediaQueuePaused', true);
        this.ctx.stepsRepo.markStep(job.episodeId, 'assets', 'failed', null, message);

        const ep = this.ctx.episodesRepo.getById(job.episodeId);
        if (ep) {
          const curState = this.ctx.episodesRepo.parsePipelineState(ep);
          if (curState.active) {
            this.ctx.episodesRepo.updatePipelineState(ep.id, {
              ...curState,
              active: true,
              stage: 'paused_for_flow',
              lastError: message,
            });
          }
        }

        const activeFlowAccountLabel = this.ctx.settingsRepo.get<string>(
          'activeFlowAccountLabel',
          'flow-1'
        );
        this.ctx.eventBus?.emit({ type: 'job:updated', job: reviewRow });
        this.ctx.eventBus?.emit({
          type: 'flow:updated',
          status: {
            mode: 'direct-mcp',
            activeFlowAccountLabel,
            mediaQueuePaused: true,
            connected: err.code !== 'auth_required',
            creditsRemaining: err.code === 'out_of_credits' ? 0 : null,
            message,
            needsReviewCount: this.ctx.jobsRepo
              .list()
              .filter((j) => j.type === 'media_gen' && j.status === 'needs_review').length,
          },
        });
        this.ctx.eventBus?.emit({ type: 'episode:updated', episodeId: job.episodeId, step: 'assets' });
        const waiter = this.waitResolvers.get(job.id);
        if (waiter) {
          this.waitResolvers.delete(job.id);
          waiter.reject(err);
        }
        return;
      }

      this.ctx.stepsRepo.markStep(job.episodeId, step, 'failed', null, message);
      const failedRow = this.ctx.jobsRepo.markFailed(job.id, message);
      this.ctx.eventBus?.emit({ type: 'job:updated', job: failedRow });
      this.ctx.eventBus?.emit({ type: 'episode:updated', episodeId: job.episodeId, step });
      const waiter = this.waitResolvers.get(job.id);
      if (waiter) {
        this.waitResolvers.delete(job.id);
        waiter.reject(err instanceof Error ? err : new Error(message));
      } else {
        void failedRow;
      }
    } finally {
      this.activeCancels.delete(job.id);
    }
  }

  private assertRunning(id: string) {
    if (this.ctx.jobsRepo.getById(id)?.status !== 'running') throw new Error('Job cancelled');
  }

  private async executeJob(job: JobRow, force: boolean): Promise<string> {
    const episode = this.ctx.episodesRepo.getById(job.episodeId);
    if (!episode) throw new Error(`Episode "${job.episodeId}" not found`);

    const brand = this.ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
    if (!brand) throw new Error(`Brand version "${episode.brandVersionId}" not found`);

    const epBaseKey = `brands/${brand.slug}/episodes/${episode.slug}`;
    const type = job.type as JobType;

    if (type === 'tts') {
      const script = this.ctx.episodesRepo.parseScript(episode);
      if (!script) throw new Error('Cannot run TTS without a saved script');

      const audioConfig = this.ctx.episodesRepo.parseAudioConfig(episode);
      const effectiveVoice = audioConfig?.voice?.trim() || brand.profile.audio.voice;
      const effectiveTempo = audioConfig?.tempo ?? brand.profile.audio.tempo;
      const presetPrompt =
        audioConfig?.tonePreset && TONE_PRESET_PROMPTS[audioConfig.tonePreset]
          ? TONE_PRESET_PROMPTS[audioConfig.tonePreset]
          : undefined;
      const effectiveStylePrompt =
        audioConfig?.stylePrompt?.trim() ||
        presetPrompt ||
        brand.profile.audio.stylePrompt;

      const rawNarration = script.segments.map((s) => s.text).join(' ');
      const normalizedText = normalizePersianForTts(rawNarration, brand.profile.audio.pronunciation);
      const inputHash = computeAudioInputHash({
        normalizedText,
        pronunciation: brand.profile.audio.pronunciation,
        ttsModel: brand.profile.audio.ttsModel,
        voice: effectiveVoice,
        tempo: effectiveTempo,
        stylePrompt: effectiveStylePrompt,
        normalizerVersion: NORMALIZER_VERSION,
      });

      const existing = this.ctx.artifactsRepo.getCurrent(episode.id, 'audio');
      if (!force && existing && existing.inputHash === inputHash && this.ctx.storage.exists(existing.storageKey)) {
        return inputHash;
      }

      // A cancelled or failed attempt must never overwrite the playable take.
      const wavKey = `${epBaseKey}/audio/narration-${job.id}.wav`;
      const m4aKey = `${epBaseKey}/audio/narration-${job.id}.m4a`;
      const controller = new AbortController();
      const timeout = AbortSignal.timeout(180_000);
      const signal = AbortSignal.any([controller.signal, timeout]);
      this.activeCancels.set(job.id, () => controller.abort());
      const tts = new GeminiTtsProvider();
      const wavPath = this.ctx.storage.resolveKey(wavKey);
      const m4aPath = this.ctx.storage.resolveKey(m4aKey);
      const res = await tts.synthesize({
        signal,
        onAudioReceived: () => this.ctx.jobsRepo.updateProgress(job.id, 80),
        text: normalizedText,
        model: brand.profile.audio.ttsModel,
        voice: effectiveVoice,
        tempo: effectiveTempo,
        stylePrompt: effectiveStylePrompt,
        loudnessLufs: brand.profile.audio.loudnessLufs,
        outWavPath: wavPath,
        outM4aPath: m4aPath,
      }).catch(async (error: unknown) => {
        await Promise.all([wavPath, wavPath + '.norm.tmp.wav', m4aPath].map(file =>
          fs.promises.rm(file, { force: true }).catch(() => undefined)
        ));
        if (timeout.aborted) throw new Error('ساخت صدا پس از ۳ دقیقه متوقف شد. اتصال به Gemini را بررسی و دوباره تلاش کنید.');
        if (error instanceof TypeError && error.message.includes('fetch')) {
          throw new Error('اتصال به سرویس صدای Gemini برقرار نشد. اینترنت و پراکسی سرور را بررسی کنید.');
        }
        throw error;
      });

      const m4aMeta = await this.ctx.storage.stat(m4aKey);
      this.assertRunning(job.id);
      this.ctx.artifactsRepo.registerArtifact({
        episodeId: episode.id,
        step: 'audio',
        storageKey: m4aKey,
        sha256: m4aMeta.sha256,
        mimeType: 'audio/mp4',
        sizeBytes: m4aMeta.sizeBytes,
        durationMs: res.durationMs,
        inputHash,
        jobId: job.id,
      });

      this.ctx.episodesRepo.resetAudioApproval(episode.id);

      this.ctx.costLedgerRepo.record({
        brandId: brand.id,
        episodeId: episode.id,
        jobId: job.id,
        provider: tts.id,
        unitType: 'tts_chars',
        units: res.charCount,
      });

      return inputHash;
    }

    if (type === 'align') {
      const script = this.ctx.episodesRepo.parseScript(episode);
      if (!script) throw new Error('Cannot run align without a saved script');
      const audioArtifact = this.ctx.artifactsRepo.getCurrent(episode.id, 'audio');
      if (!audioArtifact) throw new Error('Cannot run align before audio artifact exists');

      const transcriber = this.ctx.aiProviderManager
        ? this.ctx.aiProviderManager.getTranscribeProvider()
        : new GeminiTranscribeProvider();
      const transcribeModelKey =
        transcriber.id === 'gemini-transcribe'
          ? DEFAULT_TRANSCRIBE_MODEL
          : `${DEFAULT_TRANSCRIBE_MODEL}:${transcriber.id}`;

      const inputHash = computeTimestampsInputHash({
        audioSha256: audioArtifact.sha256,
        narrationText: script.segments.map((s) => s.text).join('\n'),
        transcribeModel: transcribeModelKey,
        alignmentVersion: ALIGNMENT_VERSION,
      });

      const existing = this.ctx.artifactsRepo.getCurrent(episode.id, 'timestamps');
      if (!force && existing && existing.inputHash === inputHash && this.ctx.storage.exists(existing.storageKey)) {
        return inputHash;
      }

      const audioPath = this.ctx.storage.resolveKey(audioArtifact.storageKey);
      const tr = await transcriber.transcribe({
        audioPath,
        scriptText: script.segments.map((s) => s.text).join('\n'),
        segmentCount: script.segments.length,
      });
      this.assertRunning(job.id);
      const aligned = alignTranscriptToScript(script.segments, tr.segments, tr.durationMs);

      const tsKey = `${epBaseKey}/audio/timestamps.json`;
      const meta = await this.ctx.storage.putText(tsKey, JSON.stringify(aligned, null, 2));
      this.assertRunning(job.id);
      this.ctx.artifactsRepo.registerArtifact({
        episodeId: episode.id,
        step: 'timestamps',
        storageKey: tsKey,
        sha256: meta.sha256,
        mimeType: 'application/json',
        sizeBytes: meta.sizeBytes,
        durationMs: tr.durationMs,
        inputHash,
        jobId: job.id,
      });

      return inputHash;
    }

    if (type === 'render_cover') {
      const coverProps = this.ctx.episodesRepo.parseCoverProps(episode);
      if (!coverProps) throw new Error('Cannot render cover without coverProps');

      if (!this.ctx.storage.exists(coverProps.rawImageKey)) {
        throw new Error(`Cover raw image not found in storage: ${coverProps.rawImageKey}`);
      }
      const rawStat = await this.ctx.storage.stat(coverProps.rawImageKey);

      const inputHash = computeCoverInputHash({
        coverProps,
        brandCover: brand.profile.cover,
        rawImageSha256: rawStat.sha256,
        templateHash: computeCoverTemplateHash(this.ctx.paths.remotionDir),
        fontsHash: computeFontsHash(this.ctx.paths.remotionDir),
      });

      const existing = this.ctx.artifactsRepo.getCurrent(episode.id, 'cover');
      if (!force && existing && existing.inputHash === inputHash && this.ctx.storage.exists(existing.storageKey)) {
        this.ctx.jobsRepo.updateProgress(job.id, 100);
        return inputHash;
      }

      const outKey = `${epBaseKey}/out/cover.png`;
      const outPath = this.ctx.storage.resolveKey(outKey);
      this.assertRunning(job.id);
      const handle = spawnRenderWorker(
        {
          type: 'render_cover',
          remotionDir: this.ctx.paths.remotionDir,
          schemaDir: path.join(this.ctx.paths.repoRoot, 'packages', 'schema'),
          cacheDir: path.join(this.ctx.paths.dataDir, '.cache'),
          dataDir: this.ctx.paths.dataDir,
          outputPath: outPath,
          inputProps: {
            cover: coverProps,
            brandCover: brand.profile.cover,
            showGuides: false,
          },
        },
        (pct) => {
          this.ctx.jobsRepo.updateProgress(job.id, pct);
          const updated = this.ctx.jobsRepo.getById(job.id);
          if (updated) this.ctx.eventBus?.emit({ type: 'job:updated', job: updated });
        }
      );

      this.activeCancels.set(job.id, handle.cancel);
      const renderRes = await handle.promise;

      this.assertRunning(job.id);
      this.ctx.settingsRepo.set('layout:' + job.id, renderRes.layout);
      this.ctx.artifactsRepo.registerArtifact({
        episodeId: episode.id,
        step: 'cover',
        storageKey: outKey,
        sha256: renderRes.sha256,
        mimeType: 'image/png',
        sizeBytes: renderRes.sizeBytes,
        inputHash,
        jobId: job.id,
      });

      return inputHash;
    }

    if (type === 'render_video') {
      const script = this.ctx.episodesRepo.parseScript(episode);
      if (!script) throw new Error('Cannot render video without script');
      if (!episode.scriptApproved) {
        throw new Error('Script must be approved before rendering video');
      }

      const audioArtifact = this.ctx.artifactsRepo.getCurrent(episode.id, 'audio');
      if (!audioArtifact) throw new Error('Missing audio artifact');

      const tsArtifact = this.ctx.artifactsRepo.getCurrent(episode.id, 'timestamps');
      if (!tsArtifact) throw new Error('Missing timestamps artifact');

      const captionsBuf = await this.ctx.storage.readBuffer(tsArtifact.storageKey);
      const captions: CaptionWord[] = z.array(CaptionWordSchema).parse(JSON.parse(captionsBuf.toString('utf8')));

      const assetArtifacts = this.ctx.artifactsRepo.listCurrentByStep(episode.id, 'assets');
      const assetMap: Record<string, string> = {};
      const assetSha256s: Record<string, string> = {};
      const assetDurations: Record<string, number> = {};
      for (const art of assetArtifacts) {
        if (art.shotKey) {
          assetMap[art.shotKey] = art.storageKey;
          assetSha256s[art.shotKey] = art.sha256;
          if (art.durationMs) assetDurations[art.shotKey] = art.durationMs;
        }
      }

      const narrationDurationMs =
        audioArtifact.durationMs ??
        (await probeAudioDurationMs(this.ctx.storage.resolveKey(audioArtifact.storageKey)));

      const videoProps = buildVideoProps({
        script,
        brand: brand.profile,
        captions,
        assetMap,
        assetDurations,
        faceScans: await faceScans(this.ctx, episode.id, script, assetArtifacts, true),
        captionSettings: EpisodeCaptionsSchema.parse(this.ctx.settingsRepo.get('captions:' + episode.id, {})),
        audio: {
          narrationKey: audioArtifact.storageKey,
          duckDb: brand.profile.video.music.duckDb,
        },
        narrationDurationMs,
        format: episode.formatId === 'ListicleReel' ? 'ListicleReel' : 'ExplainerReel',
      });

      const bundleHash = computeRemotionBundleSourceHash(
        this.ctx.paths.remotionDir,
        path.join(this.ctx.paths.repoRoot, 'packages', 'schema')
      );

      const inputHash = computeVideoInputHash({
        videoProps,
        audioSha256: audioArtifact.sha256,
        timestampsSha256: tsArtifact.sha256,
        assetSha256s,
        bundleHash,
      });

      const existing = this.ctx.artifactsRepo.getCurrent(episode.id, 'video');
      if (!force && existing && existing.inputHash === inputHash && this.ctx.storage.exists(existing.storageKey)) {
        this.ctx.jobsRepo.updateProgress(job.id, 100);
        return inputHash;
      }

      const outKey = `${epBaseKey}/out/final.mp4`;
      const outPath = this.ctx.storage.resolveKey(outKey);
      this.assertRunning(job.id);
      const handle = spawnRenderWorker(
        {
          type: 'render_video',
          remotionDir: this.ctx.paths.remotionDir,
          schemaDir: path.join(this.ctx.paths.repoRoot, 'packages', 'schema'),
          cacheDir: path.join(this.ctx.paths.dataDir, '.cache'),
          dataDir: this.ctx.paths.dataDir,
          outputPath: outPath,
          inputProps: videoProps,
        },
        (pct) => {
          this.ctx.jobsRepo.updateProgress(job.id, pct);
          const updated = this.ctx.jobsRepo.getById(job.id);
          if (updated) this.ctx.eventBus?.emit({ type: 'job:updated', job: updated });
        }
      );

      this.activeCancels.set(job.id, handle.cancel);
      const renderRes = await handle.promise;

      this.assertRunning(job.id);
      this.ctx.settingsRepo.set('layout:' + job.id, renderRes.layout);
      this.ctx.artifactsRepo.registerArtifact({
        episodeId: episode.id,
        step: 'video',
        storageKey: outKey,
        sha256: renderRes.sha256,
        mimeType: 'video/mp4',
        sizeBytes: renderRes.sizeBytes,
        durationMs: renderRes.durationMs,
        inputHash,
        jobId: job.id,
      });

      return inputHash;
    }

    if (type === 'media_gen') {
      if (!this.ctx.flowMcpManager?.isConfigured()) {
        throw new Error('FLOW_MCP_COMMAND is not configured for direct media_gen');
      }

      const payload = job.payloadJson
        ? (JSON.parse(job.payloadJson) as {
            shot?: Shot;
            resolvedPrompt?: string;
            maxCredits?: number;
            estimate?: number;
            force?: boolean;
          })
        : {};
      const shot = payload.shot;
      if (!shot) {
        throw new Error(`media_gen job "${job.id}" is missing shot payload`);
      }

      const effectiveForce = force || Boolean(payload.force);
      const existing = this.ctx.artifactsRepo.getCurrent(episode.id, 'assets', shot.shotKey);
      if (
        !effectiveForce &&
        existing &&
        job.inputHash &&
        existing.inputHash === job.inputHash &&
        this.ctx.storage.exists(existing.storageKey)
      ) {
        this.ctx.jobsRepo.updateProgress(job.id, 100);
        return job.inputHash;
      }

      const resolvedPrompt =
        payload.resolvedPrompt ??
        `${shot.prompt.trim()}, ${
          shot.type === 'image'
            ? brand.profile.media.coverStylePrompt
            : brand.profile.media.videoStylePrompt
        }`;
      const maxCredits = payload.maxCredits ?? resolveEffectiveMaxCredits(shot, brand.profile);

      const resolvedShot: Shot = {
        ...shot,
        referenceAssetKeys: shot.referenceAssetKeys?.map((k) =>
          !k.startsWith('asset:') && !path.isAbsolute(k) && this.ctx.storage.exists(k)
            ? this.ctx.storage.resolveKey(k)
            : k
        ),
      };

      const provider = await this.ctx.flowMcpManager.getProvider();
      this.assertRunning(job.id);
      const abortController = new AbortController();
      this.activeCancels.set(job.id, () => abortController.abort());

      const projectFolder = `${brand.slug}-${episode.slug}`;
      let externalJobId = job.externalJobId ?? '';
      let creditsSpent: number | undefined;
      let localFilePath: string | undefined;

      const price = payload.estimate ?? estimateShot(shot, memory(this.ctx, brand.id));
      const accountLabel = job.accountLabel || this.ctx.settingsRepo.get<string>('activeFlowAccountLabel', 'flow-1');
      const bill = (units: number) => this.ctx.costLedgerRepo.recordFlow({
        brandId: brand.id, episodeId: episode.id, jobId: job.id, provider: provider.id, accountLabel, units,
      });
      if (!externalJobId) {
        const remaining = checkBudget(this.ctx, episode.id, price, job.id);
        const genRes = await provider.generateShot({
          project: projectFolder,
          shot: resolvedShot,
          resolvedPrompt,
          maxCredits: remaining === null ? maxCredits : Math.min(maxCredits, price, remaining),
        });
        externalJobId = genRes.externalJobId;
        creditsSpent = genRes.creditsSpent;
        if (genRes.status !== 'needs_review') bill(creditsSpent ?? (remaining === null ? 0 : price));
        localFilePath = genRes.localFilePath;
        this.ctx.jobsRepo.updateExternalJobId(job.id, externalJobId);
        this.ctx.jobsRepo.updateProgress(job.id, 25);

        if (genRes.status === 'needs_review') {
          throw new FlowAuthOrCreditError('out_of_credits', 'Flow job flagged needs_review');
        }
      }

      if (!localFilePath || !fs.existsSync(localFilePath)) {
        const waitRes = await provider.waitJob(externalJobId, {
          signal: abortController.signal,
        });
        creditsSpent = waitRes.creditsSpent ?? creditsSpent;
        if (creditsSpent !== undefined) bill(creditsSpent);
        localFilePath = waitRes.localFilePath ?? localFilePath;
        this.ctx.jobsRepo.updateProgress(job.id, 75);
      }

      const isImageExt = (p?: string) =>
        Boolean(p && /\.(webp|png|jpe?g)$/i.test(p));

      if (!localFilePath || !fs.existsSync(localFilePath) || (shot.type === 'video' && isImageExt(localFilePath))) {
        try {
          const dlPath = await provider.downloadJob(externalJobId, projectFolder, {
            assetTitle: externalJobId,
          });
          if (dlPath && fs.existsSync(dlPath) && !(shot.type === 'video' && isImageExt(dlPath))) {
            localFilePath = dlPath;
          }
        } catch {
          // If fallback download fails and we still have a valid file, continue gracefully
        }
      }

      if (!localFilePath || !fs.existsSync(localFilePath)) {
        throw new Error(
          `Flow job "${externalJobId}" finished without an accessible local file (${localFilePath || 'empty'})`
        );
      }

      if (shot.type === 'video' && isImageExt(localFilePath)) {
        throw new Error(
          `Flow job "${externalJobId}" for video shot "${shot.shotKey}" returned an image file (${path.basename(localFilePath)}) instead of a video. Retry or download the MP4 directly.`
        );
      }

      const ext = path.extname(localFilePath).toLowerCase();
      const fallbackExt = shot.type === 'image' ? '.png' : '.mp4';
      const mimeType =
        MEDIA_MIME_BY_EXT[ext] ?? (shot.type === 'image' ? 'image/png' : 'video/mp4');
      const asciiBase = path
        .basename(localFilePath)
        .replace(/[^a-zA-Z0-9._-]/g, '-');
      const finalName = asciiBase.includes('.') ? asciiBase : `${shot.shotKey}${fallbackExt}`;
      const storageKey = `${epBaseKey}/assets/${shot.shotKey}/${job.id}-${finalName}`;

      const durationMs = await inspectMedia(localFilePath, mimeType, shot.type);
      this.assertRunning(job.id);
      const meta = await this.ctx.storage.copyFromPath(storageKey, localFilePath);
      this.assertRunning(job.id);
      this.ctx.artifactsRepo.registerArtifact({
        episodeId: episode.id,
        step: 'assets',
        shotKey: shot.shotKey,
        storageKey: meta.storageKey,
        sha256: meta.sha256,
        mimeType,
        sizeBytes: meta.sizeBytes,
        durationMs,
        inputHash: job.inputHash ?? meta.sha256,
        jobId: job.id,
      });

      this.ctx.jobsRepo.updateProgress(job.id, 100);
      return job.inputHash ?? meta.sha256;
    }

    if (type === 'package') {
      const pkg = await buildEpisodePackage(this.ctx, episode.id, {
        jobId: job.id,
        force,
      });
      this.ctx.jobsRepo.updateProgress(job.id, 100);
      return pkg.inputHash;
    }

    throw new Error(`Unsupported job type "${type}"`);
  }
}
