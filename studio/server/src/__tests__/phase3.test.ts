import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { startStudioServer } from '../index.js';

const execFileAsync = promisify(execFile);

describe('Phase 3: 8-brand scale, FFmpeg QA, Export ZIP, Manual Publish, Cost Reports', () => {
  it('supports 8 distinct brands, FFmpeg QA, valid ZIP export with cache hit, publish metrics, and cost ledger reports', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-phase3-test-'));
    const repoRoot = path.resolve(import.meta.dirname, '../../../..');
    const started = await startStudioServer({
      port: 0,
      paths: {
        repoRoot,
        dataDir: tmpDir,
        dbPath: path.join(tmpDir, 'studio.db'),
      },
    });

    try {
      const { baseUrl, session, runtime } = started;
      const authHeaders = {
        Authorization: `Bearer ${session.token}`,
        'Content-Type': 'application/json',
      };

      // 1. Seed 8 distinct brands across all 4 cover templates & 2 video formats
      const brandSpecs = [
        { slug: 'bugezehn', extends: 'preset:fa-edu-explainer', name: 'باگ ذهن', handle: '@bugezehn', niche: 'روانشناسی' },
        { slug: 'dark-tech', extends: 'preset:fa-dark-editorial', name: 'دیپ‌تک', handle: '@darktech_fa', niche: 'فناوری' },
        { slug: 'brand-03', extends: 'preset:fa-magazine-culture', name: 'مجله فرهنگ', handle: '@culture_fa', niche: 'فرهنگ' },
        { slug: 'brand-04', extends: 'preset:fa-bold-listicle', name: 'لیست برتر', handle: '@top_lists', niche: 'مهارت‌ها' },
        { slug: 'brand-05', extends: 'preset:fa-edu-explainer', name: 'فیزیک ساده', handle: '@easy_physics', niche: 'فیزیک' },
        { slug: 'brand-06', extends: 'preset:fa-dark-editorial', name: 'اقتصاد امروز', handle: '@econ_today', niche: 'اقتصاد' },
        { slug: 'brand-07', extends: 'preset:fa-magazine-culture', name: 'سینما پلاس', handle: '@cinema_plus', niche: 'سینما' },
        { slug: 'brand-08', extends: 'preset:fa-bold-listicle', name: 'عادت‌های طلایی', handle: '@golden_habits', niche: 'توسعه فردی' },
      ];

      for (const spec of brandSpecs) {
        const res = await fetch(`${baseUrl}/api/brands`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            slug: spec.slug,
            extends: spec.extends,
            identity: { name: spec.name, handle: spec.handle, language: 'fa', niche: spec.niche },
            cover: { brandFooter: spec.name },
          }),
        });
        expect(res.status).toBe(201);
      }

      const listBrandsRes = await fetch(`${baseUrl}/api/brands`, { headers: authHeaders });
      const brandsJson = (await listBrandsRes.json()) as { brands: unknown[] };
      expect(brandsJson.brands.length).toBe(8);

      // 2. Create episode under brand-04 (ListicleReel / bold-poster)
      const createEp = await fetch(`${baseUrl}/api/episodes`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          brandSlug: 'brand-04',
          title: '۳ نکته طلایی برای تمرکز',
          slug: '01-focus-tips',
        }),
      });
      expect(createEp.status).toBe(201);
      const ep = ((await createEp.json()) as { episode: { id: string } }).episode;

      await fetch(`${baseUrl}/api/episodes/${ep.id}/script`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          title: '۳ نکته طلایی برای تمرکز',
          hook: 'چطور در ۵ دقیقه تمرکز بگیریم؟',
          segments: [
            { id: 's01', text: 'چطور در ۵ دقیقه تمرکز بگیریم؟' },
            { id: 's02', text: 'نکته اول حذف اعلان‌های گوشی است.' },
          ],
          scenes: [
            { id: 'sc01', segmentIds: ['s01'], kind: 'title-card', onScreenText: 'تمرکز سریع' },
            { id: 'sc02', segmentIds: ['s02'], kind: 'kinetic-text', onScreenText: 'حذف اعلان‌ها' },
          ],
          cta: 'بفرست برای دوستت',
          caption: 'سه تکنیک سریع برای افزایش تمرکز روزانه',
          hashtags: ['#تمرکز', '#بهره‌وری'],
        }),
      });

      // 3. Create synthetic 1080x1920 30fps MP4 (-14 LUFS tone) & 1080x1920 PNG cover via FFmpeg
      const synDir = path.join(tmpDir, 'synthetic');
      fs.mkdirSync(synDir, { recursive: true });
      const synMp4 = path.join(synDir, 'final.mp4');
      const synPng = path.join(synDir, 'cover.png');

      await execFileAsync('ffmpeg', [
        '-y',
        '-f', 'lavfi', '-i', 'color=c=#111319:s=1080x1920:d=3:r=30',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
        '-af', 'loudnorm=I=-14:TP=-1:LRA=11',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        synMp4,
      ]);
      await execFileAsync('ffmpeg', [
        '-y',
        '-f', 'lavfi', '-i', 'color=c=#111319:s=1080x1920:d=1',
        '-frames:v', '1',
        synPng,
      ]);

      const vidKey = 'brands/brand-04/episodes/01-focus-tips/out/final.mp4';
      const covKey = 'brands/brand-04/episodes/01-focus-tips/out/cover.png';
      const vidMeta = await runtime.ctx.storage.copyFromPath(vidKey, synMp4);
      const covMeta = await runtime.ctx.storage.copyFromPath(covKey, synPng);

      runtime.ctx.artifactsRepo.registerArtifact({
        episodeId: ep.id,
        step: 'video',
        storageKey: vidMeta.storageKey,
        sha256: vidMeta.sha256,
        mimeType: 'video/mp4',
        sizeBytes: vidMeta.sizeBytes,
        durationMs: 3000,
      });
      runtime.ctx.artifactsRepo.registerArtifact({
        episodeId: ep.id,
        step: 'cover',
        storageKey: covMeta.storageKey,
        sha256: covMeta.sha256,
        mimeType: 'image/png',
        sizeBytes: covMeta.sizeBytes,
      });

      // 4. Run FFmpeg QA
      const qaRes = await fetch(`${baseUrl}/api/episodes/${ep.id}/qa`, { headers: authHeaders });
      expect(qaRes.status).toBe(200);
      const qa = (await qaRes.json()) as {
        measured: { videoWidth: number; videoHeight: number; videoFps: number; loudnessLufs: number };
        checks: Array<{ id: string; status: string }>;
      };
      expect(qa.measured.videoWidth).toBe(1080);
      expect(qa.measured.videoHeight).toBe(1920);
      expect(qa.measured.videoFps).toBe(30);
      expect(qa.checks.find((c) => c.id === 'video_resolution_fps')?.status).toBe('pass');
      expect(qa.checks.find((c) => c.id === 'cover_resolution')?.status).toBe('pass');
      expect(qa.checks.find((c) => c.id === 'audio_loudness')?.status).toBe('pass');
      expect(qa.checks.find((c) => c.id === 'caption_hashtags')?.status).toBe('pass');
      expect(qa.checks.find((c) => c.id === 'forbidden_mentions')?.status).toBe('pass');
      expect(qa.checks.find((c) => c.id === 'visual_ai_text_review')?.status).toBe('warn');

      expect(qa.checks.find(c => c.id === 'black_frames')?.status).toBe('pass');
      expect(qa.checks.find(c => c.id === 'av_sync')?.status).toBe('pass');

      // 5. Build export package ZIP + test cache hit + verify ZIP with OS .NET ZipFile
      const pkgRes1 = await fetch(`${baseUrl}/api/episodes/${ep.id}/package`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      expect(pkgRes1.status).toBe(200);
      const pkg1 = (await pkgRes1.json()) as {
        cached: boolean;
        zipStorageKey: string;
        zipUrl: string;
      };
      expect(pkg1.cached).toBe(false);

      const pkgRes2 = await fetch(`${baseUrl}/api/episodes/${ep.id}/package`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      const pkg2 = (await pkgRes2.json()) as { cached: boolean };
      expect(pkg2.cached).toBe(true);

      // Verify ZIP with an independent reader (Windows ships bsdtar).
      const zipAbs = runtime.ctx.storage.resolveKey(pkg1.zipStorageKey);
      const extractDir = path.join(tmpDir, 'extracted');
      fs.mkdirSync(extractDir);
      if (process.platform === 'win32') {
        await execFileAsync('tar.exe', ['-xf', zipAbs, '-C', extractDir]);
      } else {
        await execFileAsync('unzip', ['-q', zipAbs, '-d', extractDir]);
      }
      expect(fs.existsSync(path.join(extractDir, 'final.mp4'))).toBe(true);
      expect(fs.existsSync(path.join(extractDir, 'cover.png'))).toBe(true);
      const captionContent = fs.readFileSync(path.join(extractDir, 'caption.txt'), 'utf8');
      expect(captionContent).toContain('سه تکنیک سریع');
      expect(captionContent).toContain('#تمرکز');

      // A replacement file must not bypass QA via the ZIP cache or force flag.
      const bad = path.join(synDir, 'black.mp4');
      await execFileAsync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=black:s=1080x1920:r=30:d=1.5',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5', '-c:v', 'libx264', '-preset', 'ultrafast',
        '-c:a', 'aac', '-shortest', bad]);
      const file = runtime.ctx.storage.resolveKey(vidKey);
      fs.copyFileSync(bad, file);
      const blackQa = await (await fetch(`${baseUrl}/api/episodes/${ep.id}/qa`, { headers: authHeaders })).json() as typeof qa;
      expect(blackQa.checks.find(c => c.id === 'black_frames')?.status).toBe('fail');
      for (const force of [false, true]) {
        const denied = await fetch(`${baseUrl}/api/episodes/${ep.id}/package`, {
          method: 'POST', headers: authHeaders, body: JSON.stringify({ force }),
        });
        expect(denied.status).toBe(409);
      }
      fs.copyFileSync(synMp4, file);

      // 6. Manual publish & 7-day metrics
      const pubRes = await fetch(`${baseUrl}/api/episodes/${ep.id}/publish`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          publishedAt: '2026-12-14T10:00:00.000Z',
          postUrl: 'https://www.instagram.com/reel/C123456/',
          manualMetrics: { views: 12500, likes: 840, saves: 310, shares: 195 },
        }),
      });
      expect(pubRes.status).toBe(200);
      const pubJson = (await pubRes.json()) as {
        episode: { postUrl: string; manualMetrics: { views: number; saves: number } };
      };
      expect(pubJson.episode.postUrl).toBe('https://www.instagram.com/reel/C123456/');
      expect(pubJson.episode.manualMetrics.saves).toBe(310);

      // 7. Cost Ledger reporting by brand & Flow account
      const b1 = runtime.ctx.brandsRepo.getBySlug('bugezehn')!;
      const b4 = runtime.ctx.brandsRepo.getBySlug('brand-04')!;
      runtime.ctx.costLedgerRepo.record({
        brandId: b4.id,
        episodeId: ep.id,
        provider: 'flow-mcp',
        accountLabel: 'flow-1',
        unitType: 'flow_credits',
        units: 30,
      });
      runtime.ctx.costLedgerRepo.record({
        brandId: b4.id,
        episodeId: ep.id,
        provider: 'flow-mcp',
        accountLabel: 'flow-2',
        unitType: 'flow_credits',
        units: 20,
      });
      runtime.ctx.costLedgerRepo.record({
        brandId: b1.id,
        episodeId: ep.id,
        provider: 'gemini-tts',
        unitType: 'tts_chars',
        units: 450,
      });

      const repRes = await fetch(`${baseUrl}/api/reports/costs`, { headers: authHeaders });
      expect(repRes.status).toBe(200);
      const rep = (await repRes.json()) as {
        totals: { flowCredits: number; ttsChars: number };
        byAccount: Array<{ accountLabel: string; flowCredits: number }>;
        byBrand: Array<{ brandSlug: string; flowCredits: number }>;
      };
      expect(rep.totals.flowCredits).toBe(50);
      expect(rep.totals.ttsChars).toBe(450);
      expect(rep.byAccount.find((a) => a.accountLabel === 'flow-1')?.flowCredits).toBe(30);
      expect(rep.byAccount.find((a) => a.accountLabel === 'flow-2')?.flowCredits).toBe(20);
      expect(rep.byBrand.find((b) => b.brandSlug === 'brand-04')?.flowCredits).toBe(50);
    } finally {
      await started.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 90_000);
});
