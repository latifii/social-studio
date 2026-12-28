import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { startStudioServer } from '../index.js';

function rawHttpRequest(opts: {
  port: number;
  path: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: opts.port,
        path: opts.path,
        method: opts.method ?? 'GET',
        headers: opts.headers,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: data });
        });
      }
    );
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

describe('@studio/server Express API, security, and MediaGate', () => {
  it('enforces localhost Host/Origin/Bearer security and full MediaGate flow', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-api-test-'));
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
      const { baseUrl, port, session } = started;
      const authHeaders = {
        Authorization: `Bearer ${session.token}`,
        'Content-Type': 'application/json',
      };

      // 1. Host header check (DNS rebinding protection)
      const badHost = await rawHttpRequest({
        port,
        path: '/health',
        headers: { Host: 'evil.attacker.local:3333' },
      });
      expect(badHost.status).toBe(403);

      // 2. Foreign Origin check + ensure no CORS *
      const badOrigin = await fetch(`${baseUrl}/health`, {
        headers: { Origin: 'https://evil.example' },
      });
      expect(badOrigin.status).toBe(403);
      expect(badOrigin.headers.get('access-control-allow-origin')).not.toBe('*');

      // 3. Bearer auth check
      const noAuth = await fetch(`${baseUrl}/api/brands`);
      expect(noAuth.status).toBe(401);

      // 4. Create brand via API
      const seed = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'brands-seed', 'bugezehn.json'), 'utf8')
      );
      const createBrandRes = await fetch(`${baseUrl}/api/brands`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(seed),
      });
      expect(createBrandRes.status).toBe(201);

      // 5. Create episode & save script
      const createEpRes = await fetch(`${baseUrl}/api/episodes`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          brandSlug: 'bugezehn',
          title: 'تست مدیا گیت',
          slug: '02-media-test',
        }),
      });
      expect(createEpRes.status).toBe(201);
      const ep = ((await createEpRes.json()) as { episode: { id: string } }).episode;

      const repo = started.runtime.ctx.episodesRepo;
      expect(repo.parsePipelineState({
        ...repo.getById(ep.id)!,
        pipelineStateJson: JSON.stringify({ stage: 'idle', failedStage: null, lastError: null }),
      })).toEqual({ stage: 'idle', active: false });

      const library = await fetch(`${baseUrl}/api/episodes?view=library`, { headers: authHeaders });
      expect(library.status).toBe(200);
      expect(await library.json()).toMatchObject({
        episodes: [{
          id: ep.id, brandSlug: 'bugezehn', stage: 'idle', hasScript: false,
          videoUrl: null, coverUrl: null,
        }],
      });

      const scriptRes = await fetch(`${baseUrl}/api/episodes/${ep.id}/script`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          title: 'تست مدیا گیت',
          hook: 'چرا؟',
          segments: [
            { id: 's01', text: 'چرا مغز فریب می‌خورد؟' },
            { id: 's02', text: 'به خاطر خطای مقایسه.' },
            { id: 's03', text: 'یک نفر، دو قضاوت' },
          ],
          scenes: [
            { id: 'sc01', segmentIds: ['s01'], kind: 'clip', shotKey: 'shot-01' },
            { id: 'sc02', segmentIds: ['s02'], kind: 'still', shotKey: 'shot-02', motion: 'kenburns-in' },
            { id: 'sc07', segmentIds: ['s03'], kind: 'kinetic-text', onScreenText: 'یک نفر، دو قضاوت',
              motionGraphic: { variant: 'comparison-split', compareLeft: 'گرم', compareRight: 'سرد' } },
          ],
          cta: 'بفرست برای دوستات',
          caption: 'تست کوتاه',
          hashtags: ['#باگ_ذهن'],
        }),
      });
      expect(scriptRes.status).toBe(200);

      // 6. request_media MUST fail with 409 before human approval
      const preApproveMedia = await fetch(`${baseUrl}/api/episodes/${ep.id}/media/request`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          shots: [{ shotKey: 'shot-01', type: 'video', prompt: 'Clay brain', durationSec: 5 }],
        }),
      });
      expect(preApproveMedia.status).toBe(409);

      // 7. Human approve -> request_media succeeds with default 1_000_000 & custom maxCredits
      const approveRes = await fetch(`${baseUrl}/api/episodes/${ep.id}/approve`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(approveRes.status).toBe(200);

      const url = `${baseUrl}/api/episodes/${ep.id}`;
      const put = (endpoint: string, value: unknown) => fetch(endpoint, {
        method: 'PUT', headers: authHeaders, body: JSON.stringify(value),
      });
      const regenerateMotion = (scene: string) => fetch(url + '/scenes/' + scene + '/regenerate-motion', {
        method: 'POST', headers: authHeaders,
      });
      const original = repo.getById(ep.id)!;
      const captionSettings = { style: 'minimal', scenePositions: { sc02: 'upper-third' } };
      expect((await put(url + '/captions', { scenePositions: { missing: 'center' } })).status).toBe(409);
      expect((await put(url + '/captions', captionSettings)).status).toBe(200);
      const detail = await fetch(url, { headers: authHeaders });
      expect(await detail.json()).toMatchObject({ episode: { captionSettings, scriptApproved: true } });
      expect(repo.getById(ep.id)!.scriptHash).toBe(original.scriptHash);
      expect((await regenerateMotion('sc01')).status).toBe(409);
      expect((await regenerateMotion('missing')).status).toBe(409);
      expect((await regenerateMotion('sc07')).status).toBe(200);
      const updated = repo.getById(ep.id)!;
      expect(updated.scriptApproved).toBe(true);
      expect(updated.scriptHash).not.toBe(original.scriptHash);
      expect(repo.parseScript(updated)!.scenes[2]).toEqual({
        ...repo.parseScript(original)!.scenes[2], alternateLayout: true,
      });
      expect(repo.parsePipelineState(updated).stage).toBe('storyboard');
      expect((await regenerateMotion('sc07')).status).toBe(200);
      expect(repo.getById(ep.id)!.scriptHash).toBe(original.scriptHash);
      expect(started.runtime.ctx.jobsRepo.list(ep.id)).toHaveLength(0);
      const prefs = { videoRate: 19, imageRate: 2, preferences: 'Warm tone', visualStyle: 'blue clay' };
      const memoryUrl = baseUrl + '/api/brands/bugezehn/memory';
      expect((await put(memoryUrl, prefs)).status).toBe(200);
      const saved = await (await fetch(memoryUrl, { headers: authHeaders })).json();
      expect(saved).toMatchObject({ settings: prefs, recent: [{ hook: 'چرا؟' }] });
      const budgetUrl = url + '/budget';
      const plan = async () => (await fetch(budgetUrl, { headers: authHeaders })).json();
      expect(await plan()).toMatchObject({ estimate: 21, spent: 0, reserved: 0 });
      expect((await put(budgetUrl, { limit: -1 })).status).toBe(400);
      expect((await put(budgetUrl, { limit: 20 })).status).toBe(200);
      const media = (shots: unknown[]) => fetch(url + '/media/request', {
        method: 'POST', headers: authHeaders, body: JSON.stringify({ shots }),
      });
      const video = { shotKey: 'shot-01', type: 'video', prompt: 'Clay brain', durationSec: 5 };
      const still = { shotKey: 'shot-02', type: 'image', prompt: 'Clay lamp', maxCredits: 35 };
      expect((await media([video, still])).status).toBe(409);
      expect(started.runtime.ctx.jobsRepo.list(ep.id)).toHaveLength(0);
      expect((await put(budgetUrl, { limit: null })).status).toBe(200);
      const reqMediaRes = await fetch(`${baseUrl}/api/episodes/${ep.id}/media/request`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          shots: [
            { shotKey: 'shot-01', type: 'video', prompt: 'Clay brain', durationSec: 5 },
            { shotKey: 'shot-02', type: 'image', prompt: 'Clay lamp', maxCredits: 35 },
          ],
        }),
      });
      expect(reqMediaRes.status).toBe(201);
      const reqMediaData = (await reqMediaRes.json()) as {
        createdJobs: Array<{ job: { id: string }; maxCredits: number }>;
      };
      expect(reqMediaData.createdJobs.length).toBe(2);
      expect(reqMediaData.createdJobs[0].maxCredits).toBe(1_000_000);
      expect(reqMediaData.createdJobs[1].maxCredits).toBe(35);

      expect((await regenerateMotion('sc07')).status).toBe(409);
      const job1Id = reqMediaData.createdJobs[0].job.id;
      const job2Id = reqMediaData.createdJobs[1].job.id;
      const duplicate = await media([video, still]);
      expect(duplicate.status).toBe(201);
      expect(started.runtime.ctx.jobsRepo.list(ep.id)).toHaveLength(2);
      expect(started.runtime.ctx.jobsRepo.getById(job1Id)?.payloadJson).toContain('blue clay');
      expect(await plan()).toMatchObject({ reserved: 21 });
      expect((await put(budgetUrl, { limit: 10 })).status).toBe(409);

      // 8. register_media rejects files outside allowed import roots (403)
      const outsideFile = path.join(repoRoot, 'package.json');
      const badImport = await fetch(`${baseUrl}/api/jobs/${job1Id}/register-media`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ filePath: outsideFile }),
      });
      expect(badImport.status).toBe(403);

      // 9. register_media accepts file inside data/inbox/ and records artifact + cost_ledger
      const inboxDir = path.join(tmpDir, 'inbox');
      fs.mkdirSync(inboxDir, { recursive: true });
      const inboxClip = path.join(inboxDir, 'clip-01.mp4');
      fs.writeFileSync(inboxClip, Buffer.from('fake-mp4-bytes-for-storage-test'));
      const invalid = await fetch(`${baseUrl}/api/jobs/${job1Id}/register-media`, {
        method: 'POST', headers: authHeaders, body: JSON.stringify({ filePath: inboxClip }),
      });
      expect(invalid.status).toBe(400);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
        'color=s=64x64:d=0.2', '-c:v', 'libx264', inboxClip]);

      const okImport = await fetch(`${baseUrl}/api/jobs/${job1Id}/register-media`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          filePath: inboxClip,
          externalJobId: 'flow-ext-99',
          creditsSpent: 15,
        }),
      });
      expect(okImport.status).toBe(200);
      const importJson = (await okImport.json()) as {
        job: { status: string; externalJobId: string };
        artifact: { storageKey: string };
      };
      expect(importJson.job.status).toBe('done');
      expect(await plan()).toMatchObject({ spent: 15, reserved: 2 });
      expect(await (await media([video, still])).json()).toMatchObject({ cachedShots: ['shot-01'] });
      expect(importJson.job.externalJobId).toBe('flow-ext-99');

      // 10. Nonce storage URL serves uploaded file with Range support, wrong nonce returns 403
      const badNonce = await fetch(`${baseUrl}/api/storage/wrongnonce/${importJson.artifact.storageKey}`);
      expect(badNonce.status).toBe(403);

      const okRange = await fetch(
        `${baseUrl}/api/storage/${session.mediaNonce}/${importJson.artifact.storageKey}`,
        { headers: { Range: 'bytes=0-3' } }
      );
      expect(okRange.status).toBe(206);
      expect(Buffer.from(await okRange.arrayBuffer())).toEqual(fs.readFileSync(inboxClip).subarray(0, 4));

      // 11. Out-of-credits report pauses queue -> account-switched resumes it
      const pauseRes = await fetch(`${baseUrl}/api/jobs/${job2Id}/report-review`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          reason: 'Out of Flow credits',
          outOfCredits: true,
        }),
      });
      expect(pauseRes.status).toBe(200);

      const blockedReq = await fetch(`${baseUrl}/api/episodes/${ep.id}/media/request`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          shots: [{ shotKey: 'shot-03', type: 'image', prompt: 'Extra frame' }],
        }),
      });
      expect(blockedReq.status).toBe(409);

      const switchRes = await fetch(`${baseUrl}/api/flow/account-switched`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          accountLabel: 'flow-2',
          resumeNeedsReview: true,
          creditsRemaining: 1000,
        }),
      });
      expect(switchRes.status).toBe(200);
      const switchJson = (await switchRes.json()) as {
        status: { activeFlowAccountLabel: string; mediaQueuePaused: boolean };
        resumedJobs: number;
      };
      expect(switchJson.status.activeFlowAccountLabel).toBe('flow-2');
      expect(switchJson.status.mediaQueuePaused).toBe(false);
      expect(switchJson.resumedJobs).toBe(1);

      // Recover an existing Flow clip after a single-shot review was interrupted.
      const { ctx } = started.runtime;
      started.runtime.queue.cancelJob(job2Id);
      const recovery = ctx.jobsRepo.createJob({
        episodeId: ep.id, type: 'media_gen', payload: { shot: video },
      });
      ctx.jobsRepo.markRunning(recovery.id);
      ctx.jobsRepo.updateExternalJobId(recovery.id, 'existing-clip');
      ctx.settingsRepo.set('reviewShot:' + ep.id, video.shotKey);
      ctx.costLedgerRepo.recordFlow({ brandId: original.brandId, episodeId: ep.id,
        jobId: recovery.id, provider: 'flow-mcp', accountLabel: 'flow-2', units: 7 });
      repo.updatePipelineState(ep.id, { active: true, stage: 'media_gen' });
      started.runtime.queue.recoverOnStartup();
      const recovered = await fetch(baseUrl + '/api/jobs/' + recovery.id + '/register-media', {
        method: 'POST', headers: authHeaders, body: JSON.stringify({ filePath: inboxClip }),
      });
      expect(recovered.status).toBe(200);
      expect(ctx.jobsRepo.getById(recovery.id)).toMatchObject({ status: 'done', externalJobId: 'existing-clip' });
      expect(repo.parsePipelineState(repo.getById(ep.id)!)).toMatchObject({ active: false, stage: 'storyboard' });
      expect(ctx.costLedgerRepo.flowCosts(ep.id).filter(c => c.jobId === recovery.id))
        .toEqual([{ jobId: recovery.id, units: 7 }]);

      // Delete episode: cascades DB rows, removes settings, removes files on disk.
      ctx.settingsRepo.set('limit:' + ep.id, 42);
      ctx.settingsRepo.set('qa:' + ep.id, { overallStatus: 'pass' });
      ctx.settingsRepo.set(`storyboard:${ep.id}:shot-01`, { locked: true });
      const epDirAbs = ctx.storage.resolveKey('brands/bugezehn/episodes/02-media-test');
      expect(fs.existsSync(epDirAbs)).toBe(true);

      const delRes = await fetch(`${baseUrl}/api/episodes/${ep.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      expect(delRes.status).toBe(200);
      expect(await delRes.json()).toEqual({ ok: true, id: ep.id });

      expect(ctx.episodesRepo.getById(ep.id)).toBeNull();
      expect(ctx.stepsRepo.listByEpisode(ep.id)).toEqual([]);
      expect(ctx.artifactsRepo.listCurrentByEpisode(ep.id)).toEqual([]);
      expect(ctx.jobsRepo.list(ep.id)).toEqual([]);
      expect(ctx.settingsRepo.get('limit:' + ep.id, null)).toBeNull();
      expect(ctx.settingsRepo.get('qa:' + ep.id, null)).toBeNull();
      expect(ctx.settingsRepo.get('captions:' + ep.id, null)).toBeNull();
      expect(ctx.settingsRepo.get(`storyboard:${ep.id}:shot-01`, null)).toBeNull();
      expect(fs.existsSync(epDirAbs)).toBe(false);

      // Deleting a non-existent episode returns 404.
      const delAgain = await fetch(`${baseUrl}/api/episodes/${ep.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      expect(delAgain.status).toBe(404);
    } finally {
      await started.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
