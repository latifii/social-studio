import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStudioRuntime } from '../runtime.js';

describe('@studio/server', () => {
  it('applies SQLite WAL/FK pragmas, enforces unique constraints, versions artifacts, and recovers jobs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-server-test-'));
    const repoRoot = path.resolve(import.meta.dirname, '../../../..');
    const rt = createStudioRuntime({
      repoRoot,
      dataDir: tmpDir,
      dbPath: path.join(tmpDir, 'studio.db'),
    });

    try {
      const journalMode = rt.conn.sqlite.pragma('journal_mode', { simple: true });
      const fk = rt.conn.sqlite.pragma('foreign_keys', { simple: true });
      expect(String(journalMode).toLowerCase()).toBe('wal');
      expect(fk).toBe(1);

      const seed = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'presets', 'fa-edu-explainer.json'), 'utf8')
      );
      const brand = await rt.ctx.brandsRepo.seedOrUpdateBrand({
        ...seed,
        slug: 'test-brand',
        identity: {
          name: 'برند تست',
          handle: '@test',
          language: 'fa',
          niche: 'آموزش',
        },
      });

      const ep = rt.ctx.episodesRepo.createEpisode({
        brandSlug: brand.slug,
        title: 'اپیزود اول',
        slug: '01-first',
      });

      // Unique (brand_id, slug) constraint check
      expect(() =>
        rt.ctx.episodesRepo.createEpisode({
          brandSlug: brand.slug,
          title: 'تکراری',
          slug: '01-first',
        })
      ).toThrow();

      // Artifact versioning (is_current flips atomically)
      const art1 = rt.ctx.artifactsRepo.registerArtifact({
        episodeId: ep.id,
        step: 'cover',
        storageKey: 'brands/test-brand/episodes/01-first/out/cover-v1.png',
        sha256: 'aaa',
        mimeType: 'image/png',
        sizeBytes: 100,
      });
      const art2 = rt.ctx.artifactsRepo.registerArtifact({
        episodeId: ep.id,
        step: 'cover',
        storageKey: 'brands/test-brand/episodes/01-first/out/cover-v2.png',
        sha256: 'bbb',
        mimeType: 'image/png',
        sizeBytes: 120,
      });
      expect(art1.id).not.toBe(art2.id);
      const currentCover = rt.ctx.artifactsRepo.getCurrent(ep.id, 'cover');
      expect(currentCover?.id).toBe(art2.id);

      // Cancellation wins even if a worker returns late.
      const cancelled = rt.ctx.jobsRepo.createJob({ episodeId: ep.id, type: 'tts' });
      expect(rt.ctx.jobsRepo.markRunning(cancelled.id)?.status).toBe('running');
      expect(rt.ctx.jobsRepo.markRunning(cancelled.id)).toBeNull();
      rt.ctx.stepsRepo.markStep(ep.id, 'audio', 'running', null);
      expect(rt.queue.enqueue({ episodeId: ep.id, type: 'tts', force: true }).id).toBe(cancelled.id);
      expect(rt.ctx.jobsRepo.list(ep.id).filter(j => j.type === 'tts')).toHaveLength(1);
      rt.queue.cancelJob(cancelled.id);
      expect(rt.ctx.jobsRepo.markDone(cancelled.id).status).toBe('cancelled');
      expect(rt.ctx.jobsRepo.markFailed(cancelled.id, 'late').status).toBe('cancelled');
      expect(rt.ctx.stepsRepo.listByEpisode(ep.id).find(s => s.step === 'audio')?.status).toBe('pending');

      // Simulate a provider returning successfully after the user cancelled.
      let finish!: (hash: string) => void;
      const deferred = new Promise<string>(resolve => { finish = resolve; });
      const execute = vi.spyOn(rt.queue as unknown as { executeJob(): Promise<string> }, 'executeJob')
        .mockReturnValueOnce(deferred);
      const late = rt.queue.enqueue({ episodeId: ep.id, type: 'align' });
      const waiting = rt.queue.waitForJob(late.id);
      rt.queue.cancelJob(late.id);
      finish('late-hash');
      await expect(waiting).rejects.toThrow('cancelled');
      await new Promise(resolve => setImmediate(resolve));
      execute.mockRestore();
      expect(rt.ctx.jobsRepo.getById(late.id)?.status).toBe('cancelled');
      expect(rt.ctx.stepsRepo.listByEpisode(ep.id).find(s => s.step === 'timestamps')?.status).toBe('pending');

      // Restart recovery behavior
      const jRender = rt.ctx.jobsRepo.createJob({ episodeId: ep.id, type: 'render_cover' });
      rt.ctx.jobsRepo.markRunning(jRender.id);
      const jMedia = rt.ctx.jobsRepo.createJob({ episodeId: ep.id, type: 'media_gen' });
      rt.ctx.jobsRepo.markRunning(jMedia.id);

      const reader = createStudioRuntime(rt.paths);
      await reader.close();
      expect(rt.ctx.jobsRepo.getById(jRender.id)?.status).toBe('running');
      expect(rt.ctx.jobsRepo.getById(jMedia.id)?.status).toBe('running');
      const rec = rt.ctx.jobsRepo.recoverInterruptedOnStartup();
      expect(rec.requeued).toBe(1);
      expect(rec.needsReview).toBe(1);
      expect(rt.ctx.jobsRepo.getById(jRender.id)?.status).toBe('queued');
      expect(rt.ctx.jobsRepo.getById(jMedia.id)?.status).toBe('needs_review');
      // Even if an earlier restart flagged the job, the stale pipeline must
      // stop spinning. Recovery must not submit or retry external media.
      rt.ctx.episodesRepo.updatePipelineState(ep.id, { active: true, stage: 'media_gen' });
      rt.ctx.stepsRepo.markStep(ep.id, 'assets', 'running', null);
      const pump = vi.spyOn(rt.queue, 'pump').mockResolvedValue(undefined);
      rt.queue.recoverOnStartup();
      rt.queue.recoverOnStartup();
      pump.mockRestore();
      expect(rt.ctx.episodesRepo.parsePipelineState(rt.ctx.episodesRepo.getById(ep.id)!))
        .toMatchObject({ active: false, stage: 'failed', failedStage: 'media_gen' });
      expect(rt.ctx.stepsRepo.listByEpisode(ep.id).find(s => s.step === 'assets')?.status).toBe('failed');
      expect(rt.ctx.jobsRepo.getById(jMedia.id)?.status).toBe('needs_review');
      const urgent = rt.ctx.jobsRepo.createJob({ episodeId: ep.id, type: 'align', priority: 2 });
      await expect(rt.queue.runStandalone({ episodeId: ep.id, type: 'tts', force: false }))
        .rejects.toThrow('Cannot run TTS without a saved script');
      expect(rt.ctx.jobsRepo.listQueued().map(j => j.id)).toEqual([urgent.id, jRender.id]);
    } finally {
      await rt.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
