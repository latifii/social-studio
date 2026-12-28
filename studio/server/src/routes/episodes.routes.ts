import { faceScans } from '../services/face-placement.js';
import { balance, BudgetError, credits, recent, withMemory } from '../services/brand-memory.js';
import { assertEditable, boardData, BoardError, markReview, shotControl } from '../services/storyboard.js';
import { inspectMedia } from '../media/probe.js';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, eq, isNull, or } from 'drizzle-orm';
import { Router } from 'express';
import multer from 'multer';
import { planNarration, applyScenePlan } from '../services/scene-mix.js';
import { characters } from '../db/schema.js';
import {
  CaptionWordSchema,
  EpisodeCaptionsSchema,
  CoverProps,
  DynamicCoverInputProps,
  EpisodeAudioConfigSchema,
  EpisodeBriefSchema,
  Shot,
  VideoProps,
  VisualMix,
  VisualMixSchema,
  buildVideoProps,
} from '@studio/schema';
import {
  ScriptGenSourceImage,
  normalizeAudioFile,
  normalizePersianForTts,
  probeAudioDurationMs,
} from '@studio/providers';
import { z } from 'zod';
import { JobType } from '../repositories/jobs.repo.js';
import { StudioRuntime } from '../runtime.js';
import { RuntimeSession } from '../security.js';
import { buildEpisodePackage } from '../services/package.service.js';
import { latestQa, runEpisodeQa } from '../services/qa.service.js';
import { asyncRoute, getParamString, sanitizeAsciiFilename } from './helpers.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 250 * 1024 * 1024 },
});

const ASSET_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.json': 'application/json',
};

export function createEpisodesRouter(
  runtime: StudioRuntime,
  session: RuntimeSession
): Router {
  const router = Router();
  const { ctx, queue, mediaGate, eventBus } = runtime;

  const toMediaUrl = (storageKey: string) =>
    `/api/storage/${session.mediaNonce}/${storageKey.replace(/^\/+/, '')}`;

  router.get(
    '/episodes',
    asyncRoute((req, res) => {
      const brandSlug = typeof req.query.brandSlug === 'string' ? req.query.brandSlug : '';
      if (brandSlug) {
        const brand = ctx.brandsRepo.getBySlug(brandSlug);
        if (!brand) {
          res.status(404).json({ error: `Brand "${brandSlug}" not found` });
          return;
        }
        const list = ctx.episodesRepo.listByBrand(brand.id).map((ep) => ({
          ...ep,
          steps: ctx.stepsRepo.listByEpisode(ep.id),
        }));
        res.json({ episodes: list });
        return;
      }

      const allBrands = ctx.brandsRepo.listAll();
      if (req.query.view === 'library') {
        const episodes = allBrands.flatMap((brand) =>
          ctx.episodesRepo.listByBrand(brand.id).map((ep) => {
            const outputs = ctx.artifactsRepo.listCurrentByEpisode(ep.id);
            const cover = outputs.find(a => a.step === 'cover');
            const video = outputs.find(a => a.step === 'video');
            const state = ctx.episodesRepo.parsePipelineState(ep);
            return {
              id: ep.id, title: ep.title, brandSlug: brand.slug, episodeNumber: ep.episodeNumber,
              updatedAt: ep.updatedAt, publishedAt: ep.publishedAt,
              stage: state.stage, active: state.active, hasScript: !!ep.scriptJson,
              coverUrl: cover ? toMediaUrl(cover.storageKey) + '?v=' + cover.id : null,
              videoUrl: video ? toMediaUrl(video.storageKey) + '?v=' + video.id : null,
              durationMs: video?.durationMs ?? null,
            };
          })
        );
        res.json({ episodes });
        return;
      }
      const all = allBrands.flatMap((b) =>
        ctx.episodesRepo.listByBrand(b.id).map((ep) => ({
          ...ep,
          brandSlug: b.slug,
          brandName: b.name,
          steps: ctx.stepsRepo.listByEpisode(ep.id),
        }))
      );
      res.json({ episodes: all });
    })
  );

  router.post(
    '/episodes',
    asyncRoute((req, res) => {
      const body = z
        .object({
          brandSlug: z.string().min(1),
          title: z.string().min(1),
          slug: z.string().optional(),
          formatId: z.string().optional(),
        })
        .parse(req.body);

      const ep = ctx.episodesRepo.createEpisode(body);
      eventBus.emit({ type: 'episode:updated', episodeId: ep.id });
      res.status(201).json({ episode: ep });
    })
  );

  router.delete(
    '/episodes/:id',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }

      const pipelineState = ctx.episodesRepo.parsePipelineState(episode);
      const hasActiveJobs = ctx.jobsRepo
        .list(id)
        .some((j) => j.status === 'queued' || j.status === 'running' || j.status === 'needs_review');
      if (pipelineState.active || hasActiveJobs) {
        try {
          runtime.pipeline.cancel(id);
        } catch {
          // Continue with deletion even if cancel reports no active run.
        }
      }

      try {
        await runtime.aiProviderManager.resetSessions(id);
      } catch {
        // Ignore AI session cleanup failures.
      }

      await ctx.episodesRepo.deleteEpisode(id);
      eventBus.emit({ type: 'episode:updated', episodeId: id });
      res.json({ ok: true, id });
    })
  );

  router.get(
    '/episodes/:id',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }

      const brand = ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
      if (!brand) {
        res.status(404).json({ error: 'Brand version not found' });
        return;
      }

      const steps = ctx.stepsRepo.listByEpisode(episode.id);
      const artifacts = ctx.artifactsRepo.listCurrentByEpisode(episode.id);
      const jobs = ctx.jobsRepo.list(episode.id);

      const script = ctx.episodesRepo.parseScript(episode);
      const coverProps = ctx.episodesRepo.parseCoverProps(episode);
      const brief = ctx.episodesRepo.parseBrief(episode);
      const visualMix = ctx.episodesRepo.parseVisualMix(episode) ?? brief?.visualMix ?? null;
      const audioConfig = ctx.episodesRepo.parseAudioConfig(episode);
      const captionSettings = EpisodeCaptionsSchema.parse(ctx.settingsRepo.get('captions:' + id, {}));
      const pipelineState = ctx.episodesRepo.parsePipelineState(episode);
      const shots = episode.shotsJson ? JSON.parse(episode.shotsJson) : [];
      const hashtags = episode.hashtagsJson ? JSON.parse(episode.hashtagsJson) : [];
      const manualMetrics = ctx.episodesRepo.parseManualMetrics(episode);
      const captionKey = `brands/${brand.slug}/episodes/${episode.slug}/out/caption.txt`;
      const captionTxtUrl = ctx.storage.exists(captionKey) ? toMediaUrl(captionKey) : null;

      const tsArt = artifacts.find((a) => a.step === 'timestamps');
      let captions: z.infer<typeof CaptionWordSchema>[] = [];
      if (tsArt && ctx.storage.exists(tsArt.storageKey)) {
        const raw = JSON.parse((await ctx.storage.readBuffer(tsArt.storageKey)).toString('utf8'));
        const parsed = z.array(CaptionWordSchema).safeParse(raw);
        if (parsed.success) captions = parsed.data;
      }

      let previewCoverProps: DynamicCoverInputProps | null = null;
      const coverAssetFallback = artifacts.find((a) => a.step === 'assets' && a.shotKey === 'cover');
      const effectiveCoverImageKey =
        (pipelineState.stage === 'storyboard' && coverAssetFallback && ctx.storage.exists(coverAssetFallback.storageKey)
          ? coverAssetFallback.storageKey : null) ??
        (coverProps?.rawImageKey && ctx.storage.exists(coverProps.rawImageKey)
          ? coverProps.rawImageKey
          : null) ??
        (coverAssetFallback && ctx.storage.exists(coverAssetFallback.storageKey)
          ? coverAssetFallback.storageKey
          : null);
      if (coverProps && effectiveCoverImageKey) {
        previewCoverProps = {
          cover: {
            ...coverProps,
            rawImageKey: toMediaUrl(effectiveCoverImageKey),
          },
          brandCover: brand.profile.cover,
          showGuides: false,
        };
      }

      let previewVideoProps: VideoProps | null = null;
      const audioArt = artifacts.find((a) => a.step === 'audio');
      if (script && audioArt && ctx.storage.exists(audioArt.storageKey)) {
        const assetMap: Record<string, string> = {};
        const assetDurations: Record<string, number> = {};
        for (const a of artifacts.filter((x) => x.step === 'assets' && x.shotKey)) {
          assetMap[a.shotKey!] = toMediaUrl(a.storageKey);
          if (a.durationMs) assetDurations[a.shotKey!] = a.durationMs;
        }
        try {
          const durationMs =
            audioArt.durationMs ??
            (await probeAudioDurationMs(ctx.storage.resolveKey(audioArt.storageKey)));
          previewVideoProps = buildVideoProps({
            script,
            brand: brand.profile,
            captions,
            assetMap,
            assetDurations,
            faceScans: await faceScans(ctx, id, script, artifacts, false),
            captionSettings,
            audio: {
              narrationKey: toMediaUrl(audioArt.storageKey),
              duckDb: brand.profile.video.music.duckDb,
            },
            narrationDurationMs: durationMs,
            format: episode.formatId === 'ListicleReel' ? 'ListicleReel' : 'ExplainerReel',
            allowMissingAssets: true,
          });
        } catch {
          previewVideoProps = null;
        }
      }

      res.json({
        episode: {
          ...episode,
          script,
          coverProps,
          brief,
          visualMix,
          audioConfig,
          captionSettings,
          pipelineState,
          shots,
          storyboard: boardData(ctx, episode.id, shots, toMediaUrl),
          hashtags,
          manualMetrics,
          captionTxtUrl,
        },
        brand,
        steps,
        artifacts: artifacts.map((a) => ({
          ...a,
          url: toMediaUrl(a.storageKey),
        })),
        jobs,
        captions,
        previewCoverProps,
        qaReport: latestQa(ctx, id),
        previewVideoProps,
        googleDriveUpload: runtime.googleDrive.getEpisodeUpload(id),
      });
    })
  );

  router.put(
    '/episodes/:id/script',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const narrationOnlyEdit =
        req.query.narrationOnly === '1' || req.query.narrationOnly === 'true';
      const result = await ctx.episodesRepo.saveScript(id, req.body, { narrationOnlyEdit });
      eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'script' });
      res.json(result);
    })
  );

  // Brief source upload: ONLY images (.png/.jpg/.jpeg/.webp) and text (.txt/.md). Videos strictly rejected with 400.
  router.post(
    '/episodes/:id/brief/sources',
    upload.single('file'),
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }
      const brand = ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
      if (!brand) {
        res.status(404).json({ error: 'Brand version not found' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Missing multipart file' });
        return;
      }

      const ext = path.extname(req.file.originalname).toLowerCase();
      const mime = (req.file.mimetype || '').toLowerCase();
      const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v']);
      if (VIDEO_EXTS.has(ext) || mime.startsWith('video/')) {
        res.status(400).json({
          error: 'آپلود ویدیو در منابع Brief مجاز نیست؛ فقط متن (.txt/.md) و تصویر (.png/.jpg/.webp) پشتیبانی می‌شوند.',
        });
        return;
      }

      const TEXT_EXTS = new Set(['.txt', '.md']);
      if (TEXT_EXTS.has(ext) || mime === 'text/plain' || mime === 'text/markdown') {
        const content = req.file.buffer.toString('utf8').trim();
        if (!content) {
          res.status(400).json({ error: 'فایل متنی خالی است.' });
          return;
        }
        if (content.length > 30_000) {
          res.status(400).json({ error: 'حداکثر طول مجاز فایل متنی ۳۰٬۰۰۰ کاراکتر است.' });
          return;
        }
        res.status(201).json({
          kind: 'text',
          title: path.basename(req.file.originalname),
          content,
        });
        return;
      }

      const IMAGE_MIME: Record<string, string> = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
      };
      const imageMime = IMAGE_MIME[ext];
      if (!imageMime) {
        res.status(400).json({
          error: `فرمت "${ext || mime}" پشتیبانی نمی‌شود. فقط .png/.jpg/.webp و .txt/.md مجاز هستند.`,
        });
        return;
      }

      const asciiName = `${Date.now()}-${sanitizeAsciiFilename(req.file.originalname)}`;
      const storageKey = `brands/${brand.slug}/episodes/${episode.slug}/brief-sources/${asciiName}`;
      await ctx.storage.putBuffer(storageKey, req.file.buffer);

      res.status(201).json({
        kind: 'image',
        storageKey,
        url: toMediaUrl(storageKey),
        mimeType: imageMime,
      });
    })
  );

  router.put(
    '/episodes/:id/brief',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const brief = EpisodeBriefSchema.parse(req.body);
      const ep = ctx.episodesRepo.saveBrief(id, brief);
      eventBus.emit({ type: 'episode:updated', episodeId: id });
      res.json({
        episode: ep,
        brief: ctx.episodesRepo.parseBrief(ep),
        visualMix: ctx.episodesRepo.parseVisualMix(ep),
      });
    })
  );

  async function loadBriefSourceImages(keys: string[]): Promise<ScriptGenSourceImage[]> {
    const out: ScriptGenSourceImage[] = [];
    for (const key of keys.slice(0, 6)) {
      if (!ctx.storage.exists(key)) continue;
      const buf = await ctx.storage.readBuffer(key);
      const ext = path.extname(key).toLowerCase();
      const mimeType =
        ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      out.push({
        mimeType,
        dataBase64: buf.toString('base64'),
        label: path.basename(key),
        filePath: ctx.storage.resolveKey(key),
      });
    }
    return out;
  }

  router.post(
    '/episodes/:id/script/generate',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      let episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }
      const brand = ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
      if (!brand) {
        res.status(404).json({ error: 'Brand version not found' });
        return;
      }

      if (req.body && typeof req.body === 'object' && 'topic' in req.body) {
        const parsedBrief = EpisodeBriefSchema.parse(req.body);
        episode = ctx.episodesRepo.saveBrief(id, parsedBrief);
      }

      const brief = ctx.episodesRepo.parseBrief(episode);
      if (!brief) {
        res.status(400).json({ error: 'ابتدا ایده و تنظیمات ترکیب بصری (Brief) را ذخیره کنید.' });
        return;
      }

      const prevEpisodes = recent(ctx, brand.id, id);
      const profile = withMemory(ctx, brand.id, brand.profile);
      if (brief.targetDurationSec) profile.contentRules = { ...profile.contentRules, targetDurationSec: brief.targetDurationSec };

      const existingBrandCharacters = runtime.conn.db
        .select()
        .from(characters)
        .where(
          and(
            eq(characters.brandId, brand.id),
            or(isNull(characters.episodeId), eq(characters.episodeId, id))
          )
        )
        .all()
        .map((c) => ({
          name: c.name,
          flowAssetTitle: c.flowAssetTitle,
          description: c.description,
        }));

      const sourceImages = await loadBriefSourceImages(brief.sourceImageKeys);
      const generator = runtime.aiProviderManager.getScriptGenerator();
      const genRes =
        brief.mode === 'manual-script'
          ? await generator.decoupageFromManualNarration({
              episodeId: id,
              brand: profile,
              brief,
              previousEpisodes: prevEpisodes,
              existingCharacters: existingBrandCharacters,
              sourceImages,
            })
          : await generator.generateFromBrief({
              episodeId: id,
              brand: profile,
              brief,
              previousEpisodes: prevEpisodes,
              existingCharacters: existingBrandCharacters,
              sourceImages,
            });

      if (genRes.provider === 'agy-cli') {
        if (genRes.usage?.totalTokens) {
          ctx.costLedgerRepo.record({
            brandId: brand.id,
            episodeId: id,
            provider: 'agy-cli',
            unitType: 'agy_tokens',
            units: genRes.usage.totalTokens,
          });
        }
        eventBus.emit({
          type: 'ai:updated',
          status: await runtime.aiProviderManager.getStatus({ checkLive: false }),
        });
      }

      const saved = await ctx.episodesRepo.saveScript(id, genRes.script);
      const existingCover = ctx.episodesRepo.parseCoverProps(saved.episode);
      const coverProps = ctx.episodesRepo.saveCoverProps(id, {
        template: genRes.coverSuggestion.template ?? brand.profile.cover.template,
        headline: genRes.coverSuggestion.headline,
        highlightWords: genRes.coverSuggestion.highlightWords,
        badgeText: genRes.coverSuggestion.badgeText,
        episodeLabel: genRes.coverSuggestion.episodeLabel,
        rawImageKey: existingCover?.rawImageKey ?? '',
        rawImagePrompt: genRes.coverSuggestion.rawImagePrompt,
        characters: genRes.coverSuggestion.characters,
      });

      // Auto-persist AI-suggested characters for this episode (skipping duplicates by flowAssetTitle)
      const createdCharacters = [];
      if (genRes.characterSuggestions && genRes.characterSuggestions.length > 0) {
        const existingChars = runtime.conn.db
          .select()
          .from(characters)
          .where(
            and(
              eq(characters.brandId, brand.id),
              or(isNull(characters.episodeId), eq(characters.episodeId, id))
            )
          )
          .all();
        const existingTitles = new Set(existingChars.map((c) => c.flowAssetTitle.toLowerCase()));

        for (const suggestion of genRes.characterSuggestions) {
          const cleanTitle = suggestion.flowAssetTitle.trim();
          if (!cleanTitle || existingTitles.has(cleanTitle.toLowerCase())) continue;
          existingTitles.add(cleanTitle.toLowerCase());
          const now = new Date();
          const scope = suggestion.scope === 'brand' ? 'brand' : 'episode';
          const row = {
            id: randomUUID(),
            brandId: brand.id,
            episodeId: scope === 'episode' ? id : null,
            scope,
            source: 'ai',
            name: suggestion.name.trim(),
            flowAssetTitle: cleanTitle,
            description: suggestion.description.trim(),
            defaultOutfit: suggestion.defaultOutfit.trim(),
            referenceImageKey: null,
            createdAt: now,
            updatedAt: now,
          };
          runtime.conn.db.insert(characters).values(row).run();
          createdCharacters.push(row);
        }
      }

      eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'script' });
      res.json({
        script: genRes.script,
        coverSuggestion: genRes.coverSuggestion,
        characterSuggestions: createdCharacters,
        coverProps,
        warnings: saved.warnings,
        estimatedDurationSec: saved.estimatedDurationSec,
        repaired: genRes.repaired,
        provider: genRes.provider ?? 'gemini-api',
      });
    })
  );

  router.post(
    '/episodes/:id/script/revise',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }
      const brand = ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
      if (!brand) {
        res.status(404).json({ error: 'Brand version not found' });
        return;
      }
      const currentScript = ctx.episodesRepo.parseScript(episode);
      if (!currentScript) {
        res.status(400).json({ error: 'ابتدا باید یک پیش‌نویس سناریو وجود داشته باشد.' });
        return;
      }

      const body = z.union([
        z.object({ sceneMix: VisualMixSchema }),
        z.object({ feedback: z.string().min(1) }),
      ]).parse(req.body);
      const existingCover = ctx.episodesRepo.parseCoverProps(episode);
      const brief = ctx.episodesRepo.parseBrief(episode);
      const fallbackMix: VisualMix = {
        preset: 'custom',
        videoCount: currentScript.scenes.filter((s) => s.kind === 'clip').length,
        imageCount: currentScript.scenes.filter((s) => s.kind === 'still').length,
        motionCount: currentScript.scenes.filter(
          (s) => s.kind === 'kinetic-text' || s.kind === 'title-card'
        ).length,
      };
      const sceneMix = 'sceneMix' in body ? body.sceneMix : undefined;
      const visualMix = sceneMix ?? ctx.episodesRepo.parseVisualMix(episode) ?? brief?.visualMix ?? fallbackMix;
      const plan = sceneMix && planNarration(currentScript, sceneMix);
      const profile = withMemory(ctx, brand.id, brand.profile);
      if (brief?.targetDurationSec) profile.contentRules = { ...profile.contentRules, targetDurationSec: brief.targetDurationSec };

      const existingBrandCharacters = runtime.conn.db
        .select()
        .from(characters)
        .where(
          and(
            eq(characters.brandId, brand.id),
            or(isNull(characters.episodeId), eq(characters.episodeId, id))
          )
        )
        .all()
        .map((c) => ({
          name: c.name,
          flowAssetTitle: c.flowAssetTitle,
          description: c.description,
        }));

      const generator = runtime.aiProviderManager.getScriptGenerator();
      const revRes = await generator.reviseScript({
        episodeId: id,
        brand: profile,
        previousEpisodes: recent(ctx, brand.id, id),
        currentScript,
        currentCoverSuggestion: existingCover
          ? {
              template: existingCover.template,
              headline: existingCover.headline,
              highlightWords: existingCover.highlightWords ?? [],
              badgeText: existingCover.badgeText,
              episodeLabel: existingCover.episodeLabel,
              rawImagePrompt: existingCover.rawImagePrompt ?? brand.profile.media.coverStylePrompt,
              characters: existingCover.characters,
            }
          : null,
        existingCharacters: existingBrandCharacters,
        visualMix,
        feedback: 'feedback' in body ? body.feedback : [
          'Change only visual scenes to match the required counts. Preserve narration, metadata and cover.',
          'Use exactly one scene per group below in order. Use these segments and IDs verbatim.',
          'Adapt existing prompts, characters and staging to each group. Use unique scene IDs and shot keys.',
          JSON.stringify(plan?.groups),
        ].join('\n'),
      });

      if (revRes.provider === 'agy-cli') {
        if (revRes.usage?.totalTokens) {
          ctx.costLedgerRepo.record({
            brandId: brand.id,
            episodeId: id,
            provider: 'agy-cli',
            unitType: 'agy_tokens',
            units: revRes.usage.totalTokens,
          });
        }
        eventBus.emit({
          type: 'ai:updated',
          status: await runtime.aiProviderManager.getStatus({ checkLive: false }),
        });
      }

      if (plan && sceneMix) {
        const latest = ctx.episodesRepo.getById(id);
        if (!latest || latest.scriptJson !== episode.scriptJson || latest.briefJson !== episode.briefJson) {
          res.status(409).json({ error: 'سناریو یا تنظیمات تغییر کرده است. صفحه را تازه کنید.' });
          return;
        }
        const script = applyScenePlan(currentScript, sceneMix, plan, revRes.script);
        const saved = await ctx.episodesRepo.saveScript(id, script, { visualMix: sceneMix });
        eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'script' });
        res.json({ script, warnings: saved.warnings, estimatedDurationSec: saved.estimatedDurationSec });
        return;
      }

      const saved = await ctx.episodesRepo.saveScript(id, revRes.script);
      const coverProps = ctx.episodesRepo.saveCoverProps(id, {
        template: revRes.coverSuggestion.template ?? brand.profile.cover.template,
        headline: revRes.coverSuggestion.headline,
        highlightWords: revRes.coverSuggestion.highlightWords,
        badgeText: revRes.coverSuggestion.badgeText,
        episodeLabel: revRes.coverSuggestion.episodeLabel,
        rawImageKey: existingCover?.rawImageKey ?? '',
        rawImagePrompt: revRes.coverSuggestion.rawImagePrompt,
        characters: revRes.coverSuggestion.characters ?? existingCover?.characters,
      });

      eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'script' });
      res.json({
        script: revRes.script,
        coverSuggestion: revRes.coverSuggestion,
        coverProps,
        warnings: saved.warnings,
        estimatedDurationSec: saved.estimatedDurationSec,
        repaired: revRes.repaired,
        provider: revRes.provider ?? 'gemini-api',
      });
    })
  );

  // Human-only approval endpoint (not exposed on Studio MCP)
  router.post(
    '/episodes/:id/approve',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const ep = ctx.episodesRepo.approveScript(id);
      eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'script' });
      res.json({ episode: ep });
    })
  );

  router.put(
    '/episodes/:id/audio-config',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const config = EpisodeAudioConfigSchema.parse(req.body);
      const ep = ctx.episodesRepo.saveAudioConfig(id, config);
      eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'audio' });
      res.json({ episode: ep, audioConfig: ctx.episodesRepo.parseAudioConfig(ep) });
    })
  );

  // Human-only Gate 2 approval + optional automatic end-to-end pipeline start
  router.post(
    '/episodes/:id/audio/approve',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }
      if (!episode.scriptApproved) {
        res.status(409).json({ error: 'ابتدا باید دروازه ۱ (تأیید سناریو) تأیید شود.' });
        return;
      }
      const audioArt = ctx.artifactsRepo.getCurrent(episode.id, 'audio');
      if (!audioArt || !ctx.storage.exists(audioArt.storageKey)) {
        res.status(409).json({ error: 'ابتدا فایل صوتی را بسازید یا آپلود کنید.' });
        return;
      }

      const approvedEp = ctx.episodesRepo.approveAudio(id);
      const body = z.object({ autoBuild: z.boolean().optional(), review: z.boolean().optional() }).parse(req.body ?? {});
      eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'audio' });

      if (body.autoBuild !== false) {
        const pipelineState = runtime.pipeline.start(id, body.review);
        res.json({ episode: ctx.episodesRepo.getById(id), pipelineState });
        return;
      }

      res.json({
        episode: approvedEp,
        pipelineState: ctx.episodesRepo.parsePipelineState(approvedEp),
      });
    })
  );

  router.post(
    '/episodes/:id/pipeline/start',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const pipelineState = runtime.pipeline.start(id, req.body?.review === true);
      res.status(202).json({ pipelineState });
    })
  );

  router.post(
    '/episodes/:id/pipeline/resume',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const pipelineState = runtime.pipeline.resume(id);
      res.status(202).json({ pipelineState });
    })
  );

  router.post(
    '/episodes/:id/pipeline/cancel',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const pipelineState = runtime.pipeline.cancel(id);
      res.json({ pipelineState });
    })
  );

  router.route('/episodes/:id/budget').get(asyncRoute(async (req, res) => {
    res.json(await runtime.pipeline.estimate(getParamString(req.params.id)));
  })).put(asyncRoute((req, res) => {
    const id = getParamString(req.params.id);
    const ep = ctx.episodesRepo.getById(id);
    if (!ep) return void res.status(404).json({ error: 'Episode not found' });
    const { limit } = z.object({ limit: credits.nullable() }).parse(req.body);
    const current = balance(ctx, id);
    if (limit !== null && limit < current.spent + current.reserved) {
      throw new BudgetError('سقف از مجموع هزینه ثبت‌شده و اعتبار رزروشده کمتر است.');
    }
    const outstanding = ctx.jobsRepo.list(id).some(j => j.type === 'media_gen' &&
      ['queued', 'running', 'needs_review'].includes(j.status));
    if (outstanding && (current.limit === null || (limit !== null && limit < current.limit))) {
      throw new BudgetError('برای کاهش سقف ابتدا کارهای رسانه را تکمیل یا لغو کنید.');
    }
    ctx.settingsRepo.set('limit:' + id, limit);
    res.json(balance(ctx, id));
  }));

  router.post('/episodes/:id/storyboard/render', asyncRoute((req, res) => {
    res.status(202).json({ pipelineState: runtime.pipeline.renderStoryboard(getParamString(req.params.id)) });
  }));

  router.post('/episodes/:id/scenes/:sceneId/regenerate-motion', asyncRoute((req, res) => {
    const id = getParamString(req.params.id);
    const sceneId = getParamString(req.params.sceneId);
    const key = 'motion:' + sceneId;
    assertEditable(ctx, id, key);
    const alternateLayout = ctx.episodesRepo.toggleMotionLayout(id, sceneId);
    if (alternateLayout === null) throw new BoardError('صحنهٔ موشن گرافیک پیدا نشد.');
    markReview(ctx, id, key);
    res.json({ alternateLayout });
  }));

  router.put('/episodes/:id/shots/:shotKey', asyncRoute(async (req, res) => {
    const id = getParamString(req.params.id);
    const key = getParamString(req.params.shotKey);
    const patch = z.union([
      z.object({ locked: z.boolean() }).strict(),
      z.object({ prompt: z.string().trim().min(1).max(12000) }).strict(),
      z.object({ versionId: z.string().uuid() }).strict(),
    ]).parse(req.body);
    const { shots, shot } = assertEditable(ctx, id, key, 'locked' in patch && !patch.locked);
    if (!shot) throw new BoardError('شات پیدا نشد.');
    const control = shotControl(ctx, id, key);
    if ('locked' in patch) {
      const current = ctx.artifactsRepo.getCurrent(id, 'assets', key);
      if (patch.locked && (!current || !ctx.storage.exists(current.storageKey))) {
        throw new BoardError('ابتدا رسانه را بسازید.');
      }
      control.save(patch);
    } else if ('prompt' in patch) {
      shot.prompt = patch.prompt;
      ctx.episodesRepo.saveShots(id, shots);
      control.save(patch);
    } else {
      const prev = ctx.artifactsRepo.assetHistory(id).find(a => a.shotKey === key && a.id === patch.versionId);
      if (!prev || !ctx.storage.exists(prev.storageKey) || !prev.mimeType.startsWith(shot.type + '/')
          || (await ctx.storage.stat(prev.storageKey)).sha256 !== prev.sha256) {
        throw new BoardError('فایل این نسخه قابل بازیابی نیست.');
      }
      assertEditable(ctx, id, key);
      ctx.artifactsRepo.registerArtifact({ ...prev });
      markReview(ctx, id, key);
    }
    eventBus.emit({ type: 'episode:updated', episodeId: id });
    res.json({ ok: true });
  }));

  router.post(
    '/episodes/:id/shots/:shotKey/regenerate',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const shotKey = getParamString(req.params.shotKey);
      const pipelineState = runtime.pipeline.regenerateSingleShot(id, shotKey, req.body?.review === true);
      res.status(202).json({ pipelineState, shotKey });
    })
  );

  router.put(
    '/episodes/:id/meta',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const body = z
        .object({
          title: z.string().min(1).optional(),
          caption: z.string().optional(),
          hashtags: z.array(z.string()).optional(),
          plannedDate: z.string().nullable().optional(),
          formatId: z.string().optional(),
        })
        .parse(req.body);
      const ep = ctx.episodesRepo.updateMeta(id, body);
      eventBus.emit({ type: 'episode:updated', episodeId: id });
      res.json({ episode: ep });
    })
  );

  router.put(
    '/episodes/:id/cover',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const cover = ctx.episodesRepo.saveCoverProps(id, req.body);
      eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'cover' });
      res.json({ cover });
    })
  );

  router.post(
    '/episodes/:id/cover/redesign',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }
      const brand = ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
      if (!brand) {
        res.status(404).json({ error: 'Brand version not found' });
        return;
      }

      const body = z
        .object({
          instructions: z.string().trim().min(1, 'لطفاً توضیحات بازطراحی کاور را وارد کنید.').max(4000),
          redesignText: z.boolean().optional().default(false),
          autoRender: z.boolean().optional().default(true),
        })
        .parse(req.body ?? {});

      const existingCover = ctx.episodesRepo.parseCoverProps(episode);
      const currentCover: CoverProps = existingCover ?? {
        template: brand.profile.cover.template,
        headline: episode.title,
        highlightWords: [],
        badgeText: brand.profile.identity.name,
        episodeLabel: `قسمت ${episode.episodeNumber}`,
        rawImageKey: '',
      };

      const existingBrandCharacters = runtime.conn.db
        .select()
        .from(characters)
        .where(
          and(
            eq(characters.brandId, brand.id),
            or(isNull(characters.episodeId), eq(characters.episodeId, id))
          )
        )
        .all()
        .map((c) => ({
          name: c.name,
          flowAssetTitle: c.flowAssetTitle,
          description: c.description,
        }));

      const script = ctx.episodesRepo.parseScript(episode);
      const generator = runtime.aiProviderManager.getScriptGenerator();
      if (!generator.redesignCover) {
        res.status(501).json({ error: 'موتور هوش مصنوعی فعلی از بازطراحی کاور پشتیبانی نمی‌کند.' });
        return;
      }

      const aiRes = await generator.redesignCover({
        episodeId: id,
        brand: withMemory(ctx, brand.id, brand.profile),
        episodeTitle: episode.title,
        script,
        currentCover,
        existingCharacters: existingBrandCharacters,
        instructions: body.instructions,
        redesignText: body.redesignText,
      });

      if (aiRes.provider === 'agy-cli') {
        if (aiRes.usage?.totalTokens) {
          ctx.costLedgerRepo.record({
            brandId: brand.id,
            episodeId: id,
            provider: 'agy-cli',
            unitType: 'agy_tokens',
            units: aiRes.usage.totalTokens,
          });
        }
        eventBus.emit({
          type: 'ai:updated',
          status: await runtime.aiProviderManager.getStatus({ checkLive: false }),
        });
      }

      const nextCover = ctx.episodesRepo.saveCoverProps(id, {
        template: body.redesignText
          ? (aiRes.coverSuggestion.template ?? currentCover.template)
          : currentCover.template,
        headline: body.redesignText ? aiRes.coverSuggestion.headline : currentCover.headline,
        highlightWords: body.redesignText
          ? aiRes.coverSuggestion.highlightWords
          : (currentCover.highlightWords ?? []),
        badgeText: body.redesignText ? aiRes.coverSuggestion.badgeText : currentCover.badgeText,
        episodeLabel: body.redesignText
          ? aiRes.coverSuggestion.episodeLabel
          : currentCover.episodeLabel,
        rawImageKey: currentCover.rawImageKey,
        rawImagePrompt: aiRes.coverSuggestion.rawImagePrompt,
        characters: aiRes.coverSuggestion.characters ?? currentCover.characters,
      });

      // Match requested characters to Flow 'asset:<slug>' refs
      const requestedChars = aiRes.coverSuggestion.characters ?? [];
      const refAssetKeys: string[] = [];
      for (const reqChar of requestedChars) {
        const needle = reqChar.replace(/^asset:/i, '').trim().toLowerCase();
        const found = existingBrandCharacters.find(
          (c) =>
            c.flowAssetTitle.trim().toLowerCase() === needle ||
            c.name.trim().toLowerCase() === needle
        );
        if (found) refAssetKeys.push(`asset:${found.flowAssetTitle.trim()}`);
      }

      const coverShot: Shot = {
        shotKey: 'cover',
        type: 'image',
        prompt: aiRes.coverSuggestion.rawImagePrompt,
        aspectRatio: '9:16',
        ...(refAssetKeys.length > 0 ? { referenceAssetKeys: [...new Set(refAssetKeys)].slice(0, 2) } : {}),
      };

      const existingShots: Shot[] = episode.shotsJson ? JSON.parse(episode.shotsJson) : [];
      const updatedShots = [
        ...existingShots.filter((s) => s.shotKey !== 'cover'),
        coverShot,
      ];

      const reqRes = await mediaGate.requestMedia(id, updatedShots, {
        forceShotKeys: ['cover'],
      });
      const coverJob = reqRes.createdJobs.find((j) => j.shot.shotKey === 'cover')?.job ?? null;

      eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'cover' });

      if (coverJob && reqRes.mode === 'direct-mcp') {
        void queue.pump();
        void queue
          .waitForJob(coverJob.id)
          .then(() => {
            const epNow = ctx.episodesRepo.getById(id);
            const curCover = epNow ? ctx.episodesRepo.parseCoverProps(epNow) : null;
            const coverAsset = ctx.artifactsRepo.getCurrent(id, 'assets', 'cover');
            if (curCover && coverAsset && ctx.storage.exists(coverAsset.storageKey)) {
              ctx.episodesRepo.saveCoverProps(id, {
                ...curCover,
                rawImageKey: coverAsset.storageKey,
              });
              eventBus.emit({ type: 'episode:updated', episodeId: id, step: 'cover' });
              if (body.autoRender) {
                queue.enqueue({ episodeId: id, type: 'render_cover', force: true });
              }
            }
          })
          .catch(() => undefined);
      }

      res.status(202).json({
        cover: nextCover,
        coverSuggestion: aiRes.coverSuggestion,
        mediaJobId: coverJob?.id ?? null,
        mode: reqRes.mode,
        autoRender: body.autoRender,
        provider: aiRes.provider ?? 'gemini-api',
      });
    })
  );

  router.put('/episodes/:id/captions', asyncRoute((req, res) => {
    const id = getParamString(req.params.id);
    assertEditable(ctx, id, '');
    const settings = EpisodeCaptionsSchema.parse(req.body);
    const script = ctx.episodesRepo.parseScript(ctx.episodesRepo.getById(id)!);
    const ids = new Set(script?.scenes.map(scene => scene.id));
    if (Object.keys(settings.scenePositions ?? {}).some(key => !ids.has(key))) {
      throw new BoardError('صحنهٔ انتخابی در این قسمت وجود ندارد.');
    }
    ctx.settingsRepo.set('captions:' + id, settings);
    markReview(ctx, id, '');
    res.json({ captionSettings: settings });
  }));

  router.put(
    '/episodes/:id/timestamps',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }
      const brand = ctx.brandsRepo.getById(episode.brandId);
      if (!brand) {
        res.status(404).json({ error: 'Brand not found' });
        return;
      }

      const words = z.array(CaptionWordSchema).parse(req.body);
      const tsKey = `brands/${brand.slug}/episodes/${episode.slug}/audio/timestamps.json`;
      const meta = await ctx.storage.putText(tsKey, JSON.stringify(words, null, 2));
      const durationMs = words.length > 0 ? Math.max(...words.map((w) => w.endMs)) : null;

      const artifact = ctx.artifactsRepo.registerArtifact({
        episodeId: episode.id,
        step: 'timestamps',
        storageKey: tsKey,
        sha256: meta.sha256,
        mimeType: 'application/json',
        sizeBytes: meta.sizeBytes,
        durationMs,
        inputHash: `manual-${meta.sha256.slice(0, 16)}`,
      });
      ctx.stepsRepo.markStep(episode.id, 'timestamps', 'done', artifact.inputHash, null);
      ctx.stepsRepo.markDependentStepsStale(episode.id, ['video', 'package']);
      eventBus.emit({ type: 'episode:updated', episodeId: episode.id, step: 'timestamps' });
      res.json({ artifact, captions: words });
    })
  );

  router.post(
    '/episodes/:id/normalize-preview',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }
      const brand = ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
      if (!brand) {
        res.status(404).json({ error: 'Brand version not found' });
        return;
      }
      const body = z.object({ text: z.string().optional() }).parse(req.body ?? {});
      const script = ctx.episodesRepo.parseScript(episode);
      const sourceText = body.text ?? script?.segments.map((s) => s.text).join(' ') ?? '';
      const normalizedText = normalizePersianForTts(sourceText, brand.profile.audio.pronunciation);
      res.json({ sourceText, normalizedText });
    })
  );

  router.post(
    '/episodes/:id/assets',
    upload.single('file'),
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const episode = ctx.episodesRepo.getById(id);
      if (!episode) {
        res.status(404).json({ error: `Episode "${id}" not found` });
        return;
      }
      const brand = ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
      if (!brand) {
        res.status(404).json({ error: 'Brand version not found' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Missing multipart file' });
        return;
      }

      const step = typeof req.body.step === 'string' ? req.body.step : 'assets';
      const shotKey =
        typeof req.body.shotKey === 'string' && req.body.shotKey.trim()
          ? req.body.shotKey.trim()
          : null;
      const ext = path.extname(req.file.originalname).toLowerCase();
      const asciiName = sanitizeAsciiFilename(req.file.originalname);
      const epBase = `brands/${brand.slug}/episodes/${episode.slug}`;

      if (step === 'audio') {
        const rawKey = `${epBase}/audio/human-raw-${asciiName}`;
        await ctx.storage.putBuffer(rawKey, req.file.buffer);
        const wavKey = `${epBase}/audio/narration.wav`;
        const m4aKey = `${epBase}/audio/narration.m4a`;
        const { durationMs } = await normalizeAudioFile({
          inputPath: ctx.storage.resolveKey(rawKey),
          outWavPath: ctx.storage.resolveKey(wavKey),
          outM4aPath: ctx.storage.resolveKey(m4aKey),
          tempo: 1,
          loudnessLufs: brand.profile.audio.loudnessLufs,
        });
        const meta = await ctx.storage.stat(m4aKey);
        const artifact = ctx.artifactsRepo.registerArtifact({
          episodeId: episode.id,
          step: 'audio',
          storageKey: meta.storageKey,
          sha256: meta.sha256,
          mimeType: 'audio/mp4',
          sizeBytes: meta.sizeBytes,
          durationMs,
          inputHash: `human-${meta.sha256.slice(0, 16)}`,
        });
        ctx.stepsRepo.markStep(episode.id, 'audio', 'done', artifact.inputHash, null);
        ctx.stepsRepo.markDependentStepsStale(episode.id, ['timestamps', 'video', 'package']);
        ctx.episodesRepo.resetAudioApproval(episode.id);
        eventBus.emit({ type: 'episode:updated', episodeId: episode.id, step: 'audio' });
        res.status(201).json({ artifact: { ...artifact, url: toMediaUrl(artifact.storageKey) } });
        return;
      }

      let storageKey: string;
      let dbStep = step;
      let dbShotKey = shotKey;
      if (step === 'cover-raw') {
        storageKey = `${epBase}/assets/cover/${randomUUID()}-${asciiName}`;
        dbStep = 'assets';
        dbShotKey = 'cover';
      } else {
        if (!shotKey) {
          res.status(400).json({ error: 'shotKey is required for step=assets' });
          return;
        }
        storageKey = `${epBase}/assets/${shotKey}/${randomUUID()}-${asciiName}`;
      }

      const planned = assertEditable(ctx, id, dbShotKey!).shot;
      const meta = await ctx.storage.putBuffer(storageKey, req.file.buffer);
      const mimeType = ASSET_MIME_BY_EXT[ext] ?? req.file.mimetype ?? 'application/octet-stream';
      let durationMs: number | null = null;
      if (planned) {
        try {
          durationMs = await inspectMedia(ctx.storage.resolveKey(storageKey), mimeType, planned.type);
          assertEditable(ctx, id, dbShotKey!);
        } catch {
          await ctx.storage.delete(storageKey);
          throw new BoardError('نوع فایل با شات سازگار نیست یا شات در حال پردازش است.');
        }
      } else if (mimeType.startsWith('video/')) {
        try {
          durationMs = await probeAudioDurationMs(ctx.storage.resolveKey(storageKey));
        } catch {
          durationMs = null;
        }
      }

      const artifact = ctx.artifactsRepo.registerArtifact({
        episodeId: episode.id,
        step: dbStep,
        shotKey: dbShotKey,
        storageKey: meta.storageKey,
        sha256: meta.sha256,
        mimeType,
        sizeBytes: meta.sizeBytes,
        durationMs,
        inputHash: `upload-${meta.sha256.slice(0, 16)}`,
      });
      if (planned) markReview(ctx, id, dbShotKey!);
      if (dbStep === 'assets' && dbShotKey !== 'cover') {
        ctx.stepsRepo.markStep(episode.id, 'assets', 'done', meta.sha256, null);
      }
      eventBus.emit({ type: 'episode:updated', episodeId: episode.id, step: dbStep });
      res.status(201).json({ artifact: { ...artifact, url: toMediaUrl(artifact.storageKey) } });
    })
  );

  router.post(
    '/episodes/:id/media/request',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const shots = Array.isArray(req.body)
        ? req.body
        : (req.body as { shots?: unknown }).shots;
      const result = await mediaGate.requestMedia(id, shots);
      res.status(201).json(result);
    })
  );

  router.get(
    '/episodes/:id/qa',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const qa = await runEpisodeQa(ctx, id, toMediaUrl);
      res.json(qa);
    })
  );

  router.post(
    '/episodes/:id/package',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const force = Boolean((req.body as { force?: boolean } | undefined)?.force);
      const result = await buildEpisodePackage(ctx, id, { force });
      res.json({
        ...result,
        zipUrl: `${toMediaUrl(result.zipStorageKey)}?download=1`,
        captionUrl: `${toMediaUrl(result.captionStorageKey)}?download=1`,
      });
    })
  );

  router.put(
    '/episodes/:id/publish',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const ep = ctx.episodesRepo.updatePublishInfo(id, req.body);
      eventBus.emit({ type: 'episode:updated', episodeId: id });
      res.json({
        episode: {
          ...ep,
          manualMetrics: ctx.episodesRepo.parseManualMetrics(ep),
        },
      });
    })
  );

  router.post(
    '/episodes/:id/jobs',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const body = z
        .object({
          type: z.enum(['tts', 'align', 'render_cover', 'render_video', 'package']),
          force: z.boolean().optional(),
        })
        .parse(req.body);
      const job = queue.enqueue({
        episodeId: id,
        type: body.type as JobType,
        force: body.force,
      });
      res.status(202).json({ job });
    })
  );

  // Also ensure fs is referenced cleanly if needed
  void fs;

  return router;
}
