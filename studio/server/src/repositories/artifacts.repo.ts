import crypto from 'node:crypto';
import { and, desc, eq, isNull, lt } from 'drizzle-orm';
import { StorageAdapter } from '@studio/providers';
import { StudioDb } from '../db/client.js';
import { artifacts } from '../db/schema.js';

export type ArtifactRow = typeof artifacts.$inferSelect;

export class ArtifactsRepository {
  constructor(
    private readonly db: StudioDb,
    private readonly storage: StorageAdapter
  ) {}

  public registerArtifact(params: {
    episodeId: string;
    step: string;
    shotKey?: string | null;
    storageKey: string;
    sha256: string;
    mimeType: string;
    sizeBytes: number;
    durationMs?: number | null;
    inputHash?: string | null;
    jobId?: string | null;
  }): ArtifactRow {
    const now = new Date();
    const id = crypto.randomUUID();
    const shotKey = params.shotKey ?? null;

    this.db.transaction((tx) => {
      // Mark prior current artifacts for the same (episodeId, step, shotKey) non-current
      const whereClause = shotKey
        ? and(
            eq(artifacts.episodeId, params.episodeId),
            eq(artifacts.step, params.step),
            eq(artifacts.shotKey, shotKey),
            eq(artifacts.isCurrent, true)
          )
        : and(
            eq(artifacts.episodeId, params.episodeId),
            eq(artifacts.step, params.step),
            isNull(artifacts.shotKey),
            eq(artifacts.isCurrent, true)
          );

      tx.update(artifacts).set({ isCurrent: false }).where(whereClause).run();

      tx
        .insert(artifacts)
        .values({
          id,
          episodeId: params.episodeId,
          step: params.step,
          shotKey,
          storageKey: params.storageKey,
          sha256: params.sha256,
          mimeType: params.mimeType,
          sizeBytes: params.sizeBytes,
          durationMs: params.durationMs ?? null,
          inputHash: params.inputHash ?? null,
          isCurrent: true,
          jobId: params.jobId ?? null,
          createdAt: now,
        })
        .run();
    });

    return this.db.select().from(artifacts).where(eq(artifacts.id, id)).get()!;
  }

  public getCurrent(episodeId: string, step: string, shotKey?: string | null): ArtifactRow | null {
    const clause = shotKey
      ? and(
          eq(artifacts.episodeId, episodeId),
          eq(artifacts.step, step),
          eq(artifacts.shotKey, shotKey),
          eq(artifacts.isCurrent, true)
        )
      : and(
          eq(artifacts.episodeId, episodeId),
          eq(artifacts.step, step),
          isNull(artifacts.shotKey),
          eq(artifacts.isCurrent, true)
        );
    return this.db.select().from(artifacts).where(clause).get() ?? null;
  }

  public assetHistory(episodeId: string): ArtifactRow[] {
    return this.db.select().from(artifacts)
      .where(and(eq(artifacts.episodeId, episodeId), eq(artifacts.step, 'assets')))
      .orderBy(desc(artifacts.createdAt)).all();
  }

  public listCurrentByEpisode(episodeId: string): ArtifactRow[] {
    return this.db
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.episodeId, episodeId), eq(artifacts.isCurrent, true)))
      .all();
  }

  public listCurrentByStep(episodeId: string, step: string): ArtifactRow[] {
    return this.db
      .select()
      .from(artifacts)
      .where(
        and(
          eq(artifacts.episodeId, episodeId),
          eq(artifacts.step, step),
          eq(artifacts.isCurrent, true)
        )
      )
      .all();
  }

  public async gcNonCurrentOlderThan(days: number): Promise<{ deletedRows: number; deletedFiles: number }> {
    const cutoff = new Date(Date.now() - days * 86400 * 1000);
    const staleRows = this.db
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.isCurrent, false), lt(artifacts.createdAt, cutoff)))
      .all();

    let deletedFiles = 0;
    for (const row of staleRows) {
      // Only delete file if no other artifact row still references the same storageKey
      const refs = this.db
        .select()
        .from(artifacts)
        .where(eq(artifacts.storageKey, row.storageKey))
        .all();
      if (refs.length <= 1 && this.storage.exists(row.storageKey)) {
        await this.storage.delete(row.storageKey);
        deletedFiles++;
      }
      this.db.delete(artifacts).where(eq(artifacts.id, row.id)).run();
    }

    return { deletedRows: staleRows.length, deletedFiles };
  }
}
