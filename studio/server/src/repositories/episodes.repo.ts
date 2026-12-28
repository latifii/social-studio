import crypto from 'node:crypto';
import fs from 'node:fs';
import { and, desc, eq, inArray, like } from 'drizzle-orm';
import {
  AsciiSlugSchema,
  CoverProps,
  CoverPropsSchema,
  EpisodeAudioConfig,
  EpisodeAudioConfigSchema,
  EpisodeBrief,
  EpisodeBriefSchema,
  ManualMetrics,
  PipelineState,
  PipelineStateSchema,
  PublishInfoSchema,
  Script,
  ScriptSchema,
  Shot,
  ShotsListSchema,
  VisualMix,
  VisualMixSchema,
  hashCanonical,
  renderScriptMarkdown,
  validateScriptAgainstBrand,
} from '@studio/schema';
import { StorageAdapter } from '@studio/providers';
import { StudioDb } from '../db/client.js';
import { characters, episodes, jobs, settings } from '../db/schema.js';
import { BrandsRepository } from './brands.repo.js';
import { StepsRepository } from './steps.repo.js';

export type EpisodeRow = typeof episodes.$inferSelect;

export class EpisodesRepository {
  constructor(
    private readonly db: StudioDb,
    private readonly storage: StorageAdapter,
    private readonly brandsRepo: BrandsRepository,
    private readonly stepsRepo: StepsRepository
  ) {}

  public createEpisode(params: {
    brandSlug: string;
    title: string;
    slug?: string;
    episodeNumber?: number;
    formatId?: string;
  }): EpisodeRow {
    const brand = this.brandsRepo.getBySlug(params.brandSlug);
    if (!brand) throw new Error(`Brand "${params.brandSlug}" not found`);

    const latest = this.db
      .select()
      .from(episodes)
      .where(eq(episodes.brandId, brand.id))
      .orderBy(desc(episodes.episodeNumber))
      .get();

    const episodeNumber = params.episodeNumber ?? (latest?.episodeNumber ?? 0) + 1;
    const rawSlug =
      params.slug ??
      `${String(episodeNumber).padStart(2, '0')}-ep-${crypto.randomUUID().slice(0, 6)}`;
    const slug = AsciiSlugSchema.parse(rawSlug);
    const formatId = params.formatId ?? brand.profile.formats.default;

    const now = new Date();
    const id = crypto.randomUUID();

    this.db
      .insert(episodes)
      .values({
        id,
        brandId: brand.id,
        brandVersionId: brand.activeVersionId,
        slug,
        episodeNumber,
        title: params.title,
        formatId,
        scriptApproved: false,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    this.stepsRepo.ensureAllSteps(id);
    return this.getById(id)!;
  }

  public getById(id: string): EpisodeRow | null {
    return this.db.select().from(episodes).where(eq(episodes.id, id)).get() ?? null;
  }

  public getByBrandAndSlug(brandId: string, slug: string): EpisodeRow | null {
    return (
      this.db
        .select()
        .from(episodes)
        .where(and(eq(episodes.brandId, brandId), eq(episodes.slug, slug)))
        .get() ?? null
    );
  }

  public listByBrand(brandId: string): EpisodeRow[] {
    return this.db
      .select()
      .from(episodes)
      .where(eq(episodes.brandId, brandId))
      .orderBy(episodes.episodeNumber)
      .all();
  }

  public async saveScript(
    episodeId: string,
    scriptRaw: unknown,
    options?: { narrationOnlyEdit?: boolean; visualMix?: VisualMix }
  ): Promise<{
    episode: EpisodeRow;
    warnings: string[];
    estimatedDurationSec: number;
    structureChanged: boolean;
  }> {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);

    const brand = this.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
    if (!brand) throw new Error(`Brand version "${episode.brandVersionId}" not found`);

    const script: Script = ScriptSchema.parse(scriptRaw);
    const brief = this.parseBrief(episode);
    const validation = validateScriptAgainstBrand(script, brief?.targetDurationSec ? {
      ...brand.profile,
      contentRules: { ...brand.profile.contentRules, targetDurationSec: brief.targetDurationSec },
    } : brand.profile);
    if (!validation.valid) {
      throw new Error(`Script validation failed:\n- ${validation.errors.join('\n- ')}`);
    }

    const existingScript = this.parseScript(episode);
    const sameStructure =
      Boolean(options?.narrationOnlyEdit) &&
      episode.scriptApproved &&
      existingScript !== null &&
      existingScript.segments.length === script.segments.length &&
      existingScript.segments.every((s, idx) => s.id === script.segments[idx].id) &&
      JSON.stringify(existingScript.scenes) === JSON.stringify(script.scenes);

    const scriptHash = hashCanonical(script);
    const now = new Date();

    if (sameStructure) {
      // Minor narration edit only: keep Gate 1 (scriptApproved) & decoupage/assets intact; reset Gate 2 (audioApproved)
      this.db
        .update(episodes)
        .set({
          title: script.title,
          scriptJson: JSON.stringify(script),
          scriptHash,
          audioApproved: false,
          audioApprovedAt: null,
          caption: script.caption,
          hashtagsJson: JSON.stringify(script.hashtags),
          updatedAt: now,
        })
        .where(eq(episodes.id, episodeId))
        .run();

      this.stepsRepo.markStep(episodeId, 'script', 'done', scriptHash);
      this.stepsRepo.markDependentStepsStale(episodeId, ['audio', 'timestamps', 'video', 'package']);
    } else {
      this.db
        .update(episodes)
        .set({
          title: script.title,
          scriptJson: JSON.stringify(script),
          scriptHash,
          ...(options?.visualMix && {
            visualMixJson: JSON.stringify(options.visualMix),
            ...(brief && { briefJson: JSON.stringify({ ...brief, visualMix: options.visualMix }) }),
          }),
          scriptApproved: false, // Reset Gate 1 whenever script structure changes
          scriptApprovedAt: null,
          audioApproved: false, // Also reset Gate 2
          audioApprovedAt: null,
          caption: script.caption,
          hashtagsJson: JSON.stringify(script.hashtags),
          updatedAt: now,
        })
        .where(eq(episodes.id, episodeId))
        .run();

      this.stepsRepo.markStep(episodeId, 'script', 'done', scriptHash);
      this.stepsRepo.markDependentStepsStale(episodeId, ['audio', 'timestamps', 'assets', 'video', 'package']);
    }

    await this.storage.putText(
      `brands/${brand.slug}/episodes/${episode.slug}/script.md`,
      renderScriptMarkdown(script)
    );

    return {
      episode: this.getById(episodeId)!,
      warnings: validation.warnings,
      estimatedDurationSec: validation.estimatedDurationSec,
      structureChanged: !sameStructure,
    };
  }

  // Only the presentation changes. The approved narration and media stay valid.
  public toggleMotionLayout(episodeId: string, sceneId: string): boolean | null {
    const episode = this.getById(episodeId);
    const script = episode && this.parseScript(episode);
    const scene = script?.scenes.find(s => s.id === sceneId);
    if (!script || !scene || (scene.kind !== 'kinetic-text' && scene.kind !== 'title-card')) return null;
    if (scene.alternateLayout) delete scene.alternateLayout;
    else scene.alternateLayout = true;
    const scriptHash = hashCanonical(script);
    this.db.update(episodes)
      .set({ scriptJson: JSON.stringify(script), scriptHash, updatedAt: new Date() })
      .where(eq(episodes.id, episodeId)).run();
    this.stepsRepo.markStep(episodeId, 'script', 'done', scriptHash);
    return !!scene.alternateLayout;
  }

  public approveScript(episodeId: string): EpisodeRow {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    if (!episode.scriptJson) {
      throw new Error(`Episode "${episodeId}" has no script to approve`);
    }
    const now = new Date();
    this.db
      .update(episodes)
      .set({
        scriptApproved: true,
        scriptApprovedAt: now,
        updatedAt: now,
      })
      .where(eq(episodes.id, episodeId))
      .run();
    return this.getById(episodeId)!;
  }

  public saveShots(episodeId: string, shotsRaw: unknown): Shot[] {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    const shots = ShotsListSchema.parse(shotsRaw);
    this.db
      .update(episodes)
      .set({ shotsJson: JSON.stringify(shots), updatedAt: new Date() })
      .where(eq(episodes.id, episodeId))
      .run();
    return shots;
  }

  public saveCoverProps(episodeId: string, coverRaw: unknown): CoverProps {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    const cover = CoverPropsSchema.parse(coverRaw);
    this.db
      .update(episodes)
      .set({ coverPropsJson: JSON.stringify(cover), updatedAt: new Date() })
      .where(eq(episodes.id, episodeId))
      .run();
    this.stepsRepo.markStep(episodeId, 'cover', 'stale', null);
    return cover;
  }

  public parseScript(episode: EpisodeRow): Script | null {
    return episode.scriptJson ? ScriptSchema.parse(JSON.parse(episode.scriptJson)) : null;
  }

  public parseCoverProps(episode: EpisodeRow): CoverProps | null {
    return episode.coverPropsJson
      ? CoverPropsSchema.parse(JSON.parse(episode.coverPropsJson))
      : null;
  }

  public updateMeta(
    episodeId: string,
    input: {
      title?: string;
      caption?: string;
      hashtags?: string[];
      plannedDate?: string | null;
      formatId?: string;
    }
  ): EpisodeRow {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    const patch: Partial<typeof episodes.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.title !== undefined) patch.title = input.title;
    if (input.caption !== undefined) patch.caption = input.caption;
    if (input.hashtags !== undefined) patch.hashtagsJson = JSON.stringify(input.hashtags);
    if (input.plannedDate !== undefined) patch.plannedDate = input.plannedDate;
    if (input.formatId !== undefined) patch.formatId = input.formatId;

    this.db.update(episodes).set(patch).where(eq(episodes.id, episodeId)).run();
    return this.getById(episodeId)!;
  }

  public updatePublishInfo(episodeId: string, rawInput: unknown): EpisodeRow {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    const parsed = PublishInfoSchema.parse(rawInput);

    const patch: Partial<typeof episodes.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.publishedAt !== undefined) {
      patch.publishedAt = parsed.publishedAt ? new Date(parsed.publishedAt) : null;
    }
    if (parsed.postUrl !== undefined) {
      patch.postUrl = parsed.postUrl ? parsed.postUrl : null;
    }
    if (parsed.manualMetrics !== undefined) {
      patch.manualMetricsJson = parsed.manualMetrics
        ? JSON.stringify({
            ...parsed.manualMetrics,
            recordedAt: parsed.manualMetrics.recordedAt ?? new Date().toISOString(),
          })
        : null;
    }

    this.db.update(episodes).set(patch).where(eq(episodes.id, episodeId)).run();
    return this.getById(episodeId)!;
  }

  public parseManualMetrics(episode: EpisodeRow): ManualMetrics | null {
    return episode.manualMetricsJson ? (JSON.parse(episode.manualMetricsJson) as ManualMetrics) : null;
  }

  public saveBrief(episodeId: string, briefRaw: unknown): EpisodeRow {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    const brief = EpisodeBriefSchema.parse(briefRaw);
    const now = new Date();
    this.db
      .update(episodes)
      .set({
        title: brief.topic,
        briefJson: JSON.stringify(brief),
        visualMixJson: JSON.stringify(brief.visualMix),
        updatedAt: now,
      })
      .where(eq(episodes.id, episodeId))
      .run();
    return this.getById(episodeId)!;
  }

  public parseBrief(episode: EpisodeRow): EpisodeBrief | null {
    return episode.briefJson ? EpisodeBriefSchema.parse(JSON.parse(episode.briefJson)) : null;
  }

  public parseVisualMix(episode: EpisodeRow): VisualMix | null {
    return episode.visualMixJson ? VisualMixSchema.parse(JSON.parse(episode.visualMixJson)) : null;
  }

  public saveAudioConfig(episodeId: string, configRaw: unknown): EpisodeRow {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    const config = EpisodeAudioConfigSchema.parse(configRaw);
    const now = new Date();
    this.db
      .update(episodes)
      .set({
        audioConfigJson: JSON.stringify(config),
        audioApproved: false,
        audioApprovedAt: null,
        updatedAt: now,
      })
      .where(eq(episodes.id, episodeId))
      .run();
    return this.getById(episodeId)!;
  }

  public parseAudioConfig(episode: EpisodeRow): EpisodeAudioConfig | null {
    return episode.audioConfigJson
      ? EpisodeAudioConfigSchema.parse(JSON.parse(episode.audioConfigJson))
      : null;
  }

  public resetAudioApproval(episodeId: string): EpisodeRow {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    const now = new Date();
    this.db
      .update(episodes)
      .set({
        audioApproved: false,
        audioApprovedAt: null,
        updatedAt: now,
      })
      .where(eq(episodes.id, episodeId))
      .run();
    return this.getById(episodeId)!;
  }

  public approveAudio(episodeId: string): EpisodeRow {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    const now = new Date();
    this.db
      .update(episodes)
      .set({
        audioApproved: true,
        audioApprovedAt: now,
        updatedAt: now,
      })
      .where(eq(episodes.id, episodeId))
      .run();
    return this.getById(episodeId)!;
  }

  public updatePipelineState(episodeId: string, stateRaw: PipelineState): EpisodeRow {
    const episode = this.getById(episodeId);
    if (!episode) throw new Error(`Episode "${episodeId}" not found`);
    const state = PipelineStateSchema.parse(stateRaw);
    this.db
      .update(episodes)
      .set({
        pipelineStateJson: JSON.stringify(state),
        updatedAt: new Date(),
      })
      .where(eq(episodes.id, episodeId))
      .run();
    return this.getById(episodeId)!;
  }

  public parsePipelineState(episode: EpisodeRow): PipelineState {
    // Older episodes stored cleared errors as null instead of omitting the fields.
    const state = JSON.parse(episode.pipelineStateJson ?? '{}', (key, value) =>
      (key === 'failedStage' || key === 'lastError') && value === null ? undefined : value
    );
    return PipelineStateSchema.parse(state);
  }

  public async deleteEpisode(episodeId: string): Promise<EpisodeRow | null> {
    const episode = this.getById(episodeId);
    if (!episode) return null;

    const brand = this.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
    const epJobs = this.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(eq(jobs.episodeId, episodeId))
      .all();
    const epCharacters = this.db
      .select({ referenceImageKey: characters.referenceImageKey })
      .from(characters)
      .where(eq(characters.episodeId, episodeId))
      .all();

    // ON DELETE CASCADE removes episode_steps, artifacts, jobs, cost_ledger, and episode-scoped characters.
    this.db.delete(episodes).where(eq(episodes.id, episodeId)).run();

    // Clean up episode-scoped settings keys.
    const keysToDelete = [
      `limit:${episodeId}`,
      `qa:${episodeId}`,
      `review:${episodeId}`,
      `captions:${episodeId}`,
      `reviewShot:${episodeId}`,
      `gdrive:episode:${episodeId}`,
      ...epJobs.map((j) => `layout:${j.id}`),
    ];
    this.db.delete(settings).where(inArray(settings.key, keysToDelete)).run();
    this.db.delete(settings).where(like(settings.key, `storyboard:${episodeId}:%`)).run();

    this.db.delete(settings).where(like(settings.key, `faces:${episodeId}:%`)).run();

    // Remove episode files on disk.
    if (brand) {
      const episodeDirKey = `brands/${brand.slug}/episodes/${episode.slug}`;
      try {
        const absDir = this.storage.resolveKey(episodeDirKey);
        await fs.promises.rm(absDir, { recursive: true, force: true });
      } catch {
        // Ignore filesystem cleanup errors if directory doesn't exist.
      }
    }

    for (const ch of epCharacters) {
      if (ch.referenceImageKey) {
        try {
          await this.storage.delete(ch.referenceImageKey);
        } catch {
          // Ignore missing reference image.
        }
      }
    }

    return episode;
  }
}
