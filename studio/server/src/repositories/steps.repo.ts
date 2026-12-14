import crypto from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { StudioDb } from '../db/client.js';
import { episodeSteps } from '../db/schema.js';

export const ALL_EPISODE_STEPS = [
  'script',
  'audio',
  'timestamps',
  'assets',
  'cover',
  'video',
  'package',
] as const;

export type EpisodeStepName = (typeof ALL_EPISODE_STEPS)[number];
export type EpisodeStepStatus = 'pending' | 'running' | 'done' | 'failed' | 'stale';

export class StepsRepository {
  constructor(private readonly db: StudioDb) {}

  public ensureAllSteps(episodeId: string, initialStatus: EpisodeStepStatus = 'pending'): void {
    const now = new Date();
    for (const step of ALL_EPISODE_STEPS) {
      const existing = this.db
        .select()
        .from(episodeSteps)
        .where(and(eq(episodeSteps.episodeId, episodeId), eq(episodeSteps.step, step)))
        .get();
      if (!existing) {
        this.db
          .insert(episodeSteps)
          .values({
            id: crypto.randomUUID(),
            episodeId,
            step,
            status: initialStatus,
            updatedAt: now,
          })
          .run();
      }
    }
  }

  public markStep(
    episodeId: string,
    step: EpisodeStepName,
    status: EpisodeStepStatus,
    inputHash: string | null,
    error: string | null = null
  ): void {
    this.ensureAllSteps(episodeId);
    this.db
      .update(episodeSteps)
      .set({
        status,
        inputHash,
        error,
        updatedAt: new Date(),
      })
      .where(and(eq(episodeSteps.episodeId, episodeId), eq(episodeSteps.step, step)))
      .run();
  }

  public markDependentStepsStale(episodeId: string, steps: EpisodeStepName[]): void {
    if (steps.length === 0) return;
    this.db
      .update(episodeSteps)
      .set({
        status: 'stale',
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(episodeSteps.episodeId, episodeId),
          inArray(episodeSteps.step, steps),
          inArray(episodeSteps.status, ['done', 'failed'])
        )
      )
      .run();
  }

  public listByEpisode(episodeId: string) {
    return this.db
      .select()
      .from(episodeSteps)
      .where(eq(episodeSteps.episodeId, episodeId))
      .all();
  }
}
