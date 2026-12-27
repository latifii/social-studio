import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { StudioDb } from '../db/client.js';
import { jobs } from '../db/schema.js';

export type JobType = 'tts' | 'align' | 'media_gen' | 'render_cover' | 'render_video' | 'package';
export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'needs_review' | 'cancelled';
export type JobRow = typeof jobs.$inferSelect;

export class JobsRepository {
  constructor(private readonly db: StudioDb) {}

  public createJob(params: {
    episodeId: string;
    type: JobType;
    priority?: number;
    inputHash?: string | null;
    payload?: unknown;
    provider?: string | null;
    accountLabel?: string | null;
  }): JobRow {
    const now = new Date();
    const id = crypto.randomUUID();
    this.db
      .insert(jobs)
      .values({
        id,
        episodeId: params.episodeId,
        type: params.type,
        status: 'queued',
        priority: params.priority ?? 0,
        progressPct: 0,
        inputHash: params.inputHash ?? null,
        payloadJson: params.payload !== undefined ? JSON.stringify(params.payload) : null,
        attempts: 0,
        provider: params.provider ?? null,
        accountLabel: params.accountLabel ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getById(id)!;
  }

  public getById(id: string): JobRow | null {
    return this.db.select().from(jobs).where(eq(jobs.id, id)).get() ?? null;
  }

  public list(episodeId?: string): JobRow[] {
    if (episodeId) {
      return this.db
        .select()
        .from(jobs)
        .where(eq(jobs.episodeId, episodeId))
        .orderBy(desc(jobs.createdAt))
        .all();
    }
    return this.db.select().from(jobs).orderBy(desc(jobs.createdAt)).all();
  }

  public mediaReviewEpisodes(): string[] {
    return this.db.selectDistinct({ episodeId: jobs.episodeId }).from(jobs)
      .where(and(eq(jobs.type, 'media_gen'), eq(jobs.status, 'needs_review')))
      .all().map(row => row.episodeId);
  }

  public listQueued(): JobRow[] {
    return this.db.select().from(jobs).where(eq(jobs.status, 'queued'))
      .orderBy(desc(jobs.priority), asc(jobs.createdAt)).all();
  }

  public markRunning(jobId: string): JobRow | null {
    const existing = this.getById(jobId);
    const now = new Date();
    const result = this.db
      .update(jobs)
      .set({
        status: 'running',
        attempts: (existing?.attempts ?? 0) + 1,
        startedAt: now,
        updatedAt: now,
      })
      .where(and(eq(jobs.id, jobId), eq(jobs.status, 'queued')))
      .run();
    return result.changes ? this.getById(jobId) : null;
  }

  public updateProgress(jobId: string, progressPct: number): void {
    this.db
      .update(jobs)
      .set({
        progressPct: Math.min(100, Math.max(0, Math.round(progressPct))),
        updatedAt: new Date(),
      })
      .where(and(eq(jobs.id, jobId), eq(jobs.status, 'running')))
      .run();
  }

  public markDone(jobId: string): JobRow {
    const now = new Date();
    this.db
      .update(jobs)
      .set({
        status: 'done',
        progressPct: 100,
        error: null,
        finishedAt: now,
        updatedAt: now,
      })
      .where(and(eq(jobs.id, jobId), inArray(jobs.status, ['running', 'queued', 'needs_review'])))
      .run();
    return this.getById(jobId)!;
  }

  public markFailed(jobId: string, error: string): JobRow {
    const now = new Date();
    this.db
      .update(jobs)
      .set({
        status: 'failed',
        error,
        finishedAt: now,
        updatedAt: now,
      })
      .where(and(eq(jobs.id, jobId), eq(jobs.status, 'running')))
      .run();
    return this.getById(jobId)!;
  }

  public markCancelled(jobId: string): JobRow | null {
    const existing = this.getById(jobId);
    if (!existing) return null;
    const now = new Date();
    this.db
      .update(jobs)
      .set({
        status: 'cancelled',
        finishedAt: now,
        updatedAt: now,
      })
      .where(and(eq(jobs.id, jobId), inArray(jobs.status, ['queued', 'running', 'needs_review'])))
      .run();
    return this.getById(jobId);
  }

  /**
   * Spec Section 8.1 Restart Recovery:
   * - Local deterministic jobs ('tts','align','render_cover','render_video','package') -> 'queued'
   * - Paid/external Flow jobs ('media_gen') -> 'needs_review' (never auto-retried blindly)
   */
  public recoverInterruptedOnStartup(): { requeued: number; needsReview: number } {
    const now = new Date();
    const resRequeued = this.db
      .update(jobs)
      .set({ status: 'queued', updatedAt: now })
      .where(
        and(
          eq(jobs.status, 'running'),
          inArray(jobs.type, ['tts', 'align', 'render_cover', 'render_video', 'package'])
        )
      )
      .run();

    const resReview = this.db
      .update(jobs)
      .set({
        status: 'needs_review',
        error: 'Server restarted while media_gen job was running; verify Flow status before resuming',
        updatedAt: now,
      })
      .where(and(eq(jobs.status, 'running'), eq(jobs.type, 'media_gen')))
      .run();

    return {
      requeued: resRequeued.changes,
      needsReview: resReview.changes,
    };
  }

  public markNeedsReview(jobId: string, error: string, externalJobId?: string): JobRow {
    const now = new Date();
    const patch: Partial<typeof jobs.$inferInsert> = {
      status: 'needs_review',
      error,
      updatedAt: now,
    };
    if (externalJobId !== undefined) {
      patch.externalJobId = externalJobId;
    }
    this.db.update(jobs).set(patch).where(and(eq(jobs.id, jobId), inArray(jobs.status, ['queued', 'running', 'needs_review']))).run();
    return this.getById(jobId)!;
  }

  public updateExternalJobId(jobId: string, externalJobId: string | null): void {
    this.db
      .update(jobs)
      .set({ externalJobId, updatedAt: new Date() })
      .where(eq(jobs.id, jobId))
      .run();
  }

  public resumeNeedsReviewMediaJobs(accountLabel?: string): number {
    const now = new Date();
    const patch: Partial<typeof jobs.$inferInsert> = {
      status: 'queued',
      error: null,
      updatedAt: now,
    };
    if (accountLabel) {
      patch.accountLabel = accountLabel;
    }
    const res = this.db
      .update(jobs)
      .set(patch)
      .where(and(eq(jobs.type, 'media_gen'), eq(jobs.status, 'needs_review')))
      .run();
    return res.changes;
  }
}
