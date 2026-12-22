import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { expect, it } from 'vitest';
import { buildReviseScriptPrompt } from '@studio/providers';
import { createStudioRuntime } from '../runtime.js';
import { balance, BudgetError, recent, withMemory } from '../services/brand-memory.js';

it('isolates brand memory and rejects a paid regeneration before starting the pipeline', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-'));
  const runtime = createStudioRuntime({ dataDir, dbPath: path.join(dataDir, 'studio.db') });
  const { ctx } = runtime;
  try {
    const seed = JSON.parse(fs.readFileSync(path.join(runtime.paths.presetsDir, 'fa-edu-explainer.json'), 'utf8'));
    seed.identity = { name: 'نمونه', handle: '@sample', niche: 'آموزش', language: 'fa' };
    const brand = await ctx.brandsRepo.seedOrUpdateBrand({ ...seed, slug: 'first-brand' });
    const other = await ctx.brandsRepo.seedOrUpdateBrand({ ...seed, slug: 'second-brand' });
    const profile = ctx.brandsRepo.getBySlug(brand.slug)!.profile;
    const episode = ctx.episodesRepo.createEpisode({ brandSlug: brand.slug, title: 'نمونه', slug: 'ep-one' });
    const id = episode.id;
    ctx.settingsRepo.set('memory:' + brand.id, {
      videoRate: 17, imageRate: 1, preferences: 'Warm narration', visualStyle: 'Frosted glass',
    });
    const saved = await ctx.episodesRepo.saveScript(id, {
      title: 'نمونه', hook: 'چرا؟', segments: [{ id: 's01', text: 'چرا مغز فریب می‌خورد؟' }],
      scenes: [{ id: 'sc01', segmentIds: ['s01'], kind: 'clip', shotKey: 'main' }],
      cta: 'بفرست', caption: 'تست', hashtags: ['#تست'],
    });
    expect(recent(ctx, brand.id, id)).toEqual([]);
    expect(recent(ctx, other.id)).toEqual([]);
    expect(withMemory(ctx, other.id, profile)).toEqual(profile);
    const prompt = buildReviseScriptPrompt({
      brand: withMemory(ctx, brand.id, profile),
      currentScript: ctx.episodesRepo.parseScript(saved.episode)!,
      previousEpisodes: recent(ctx, brand.id), feedback: 'Shorten',
      visualMix: { preset: 'custom', videoCount: 1, imageCount: 0, motionCount: 0 },
    });
    expect(prompt).toContain('Warm narration');
    expect(prompt).toContain('Frosted glass');
    expect(prompt).toContain('1. نمونه');
    ctx.episodesRepo.approveScript(id);
    const audio = await ctx.storage.putBuffer('test/audio.wav', Buffer.from('unused'));
    ctx.artifactsRepo.registerArtifact({ ...audio, episodeId: id, step: 'audio', mimeType: 'audio/wav' });
    ctx.episodesRepo.approveAudio(id);
    ctx.settingsRepo.set('limit:' + id, 16);
    expect(() => runtime.pipeline.regenerateSingleShot(id, 'main', true)).toThrow(BudgetError);
    expect(ctx.jobsRepo.list(id)).toHaveLength(0);
    expect(balance(ctx, id)).toMatchObject({ remaining: 16, spent: 0, reserved: 0 });
  } finally {
    await runtime.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
