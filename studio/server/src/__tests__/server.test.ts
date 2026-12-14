import { describe, expect, it } from 'vitest';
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

      // Restart recovery behavior
      const jRender = rt.ctx.jobsRepo.createJob({ episodeId: ep.id, type: 'render_cover' });
      rt.ctx.jobsRepo.markRunning(jRender.id);
      const jMedia = rt.ctx.jobsRepo.createJob({ episodeId: ep.id, type: 'media_gen' });
      rt.ctx.jobsRepo.markRunning(jMedia.id);

      const rec = rt.ctx.jobsRepo.recoverInterruptedOnStartup();
      expect(rec.requeued).toBe(1);
      expect(rec.needsReview).toBe(1);
      expect(rt.ctx.jobsRepo.getById(jRender.id)?.status).toBe('queued');
      expect(rt.ctx.jobsRepo.getById(jMedia.id)?.status).toBe('needs_review');
    } finally {
      await rt.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
