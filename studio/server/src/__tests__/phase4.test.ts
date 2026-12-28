import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { startStudioServer } from '../index.js';

const execFileAsync = promisify(execFile);

describe('Phase 4: Two-Gate AI Script, Voice Studio, Mock Flow MCP Automation & Single-Shot Regen', () => {
  it('runs complete Phase 4 pipeline with zero real Google Flow credits', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-phase4-test-'));
    const repoRoot = path.resolve(import.meta.dirname, '../../../..');
    const mockMediaDir = path.join(tmpDir, 'mock-flow-media');
    fs.mkdirSync(mockMediaDir, { recursive: true });
    const mockStateFile = path.join(tmpDir, 'mock-flow-state.json');

    // Create valid synthetic 1080x1920 MP4, PNG, and 2s WAV audio via FFmpeg
    const sampleMp4 = path.join(mockMediaDir, 'sample.mp4');
    const samplePng = path.join(mockMediaDir, 'sample.png');
    const sampleWav = path.join(tmpDir, 'human-voice.wav');

    await execFileAsync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=#1E293B:s=1080x1920:d=3:r=30',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono',
      '-t', '3',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k',
      sampleMp4,
    ]);
    await execFileAsync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=#F8EAD5:s=1080x1920:d=1',
      '-frames:v', '1',
      samplePng,
    ]);
    await execFileAsync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
      '-ar', '48000', '-ac', '1',
      sampleWav,
    ]);

    fs.writeFileSync(
      mockStateFile,
      JSON.stringify({ creditsRemaining: 900, failPromptSubstring: 'shot02-still', calls: [] }),
      'utf8'
    );

    // Intercept ONLY Gemini API calls (pass localhost Studio API calls through)
    const originalFetch = globalThis.fetch;
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'mock-gemini-key';

    globalThis.fetch = (async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('generativelanguage.googleapis.com')) {
        const bodyStr = String(init?.body ?? '');
        // Transcribe / Align request
        if (bodyStr.includes('Listen carefully to this Persian narration audio')) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          durationSeconds: 2.0,
                          segments: [
                            { id: 1, start: 0.0, end: 0.7, text: 'چرا ذهن ما در خرید گول می‌خورد؟' },
                            { id: 2, start: 0.7, end: 1.4, text: 'عدد اول مثل لنگر عمل می‌کند.' },
                            { id: 3, start: 1.4, end: 2.0, text: 'این نکته را بفرست برای دوستت.' },
                          ].map(segment => {
                            const terms = segment.text.split(' ');
                            const step = (segment.end - segment.start) / terms.length;
                            return { ...segment, words: terms.map((_, i) => ({
                              start: segment.start + i * step, end: segment.start + (i + 1) * step,
                            })) };
                          }),
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        // Script generation / revision request
        const isRevise = bodyStr.includes('USER REVISION FEEDBACK');
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        script: {
                          title: isRevise ? 'تله قیمت‌گذاری (اصلاح‌شده)' : 'تله قیمت‌گذاری',
                          hook: 'چرا ذهن ما در خرید گول می‌خورد؟',
                          segments: [
                            { id: 's01', text: 'چرا ذهن ما در خرید گول می‌خورد؟', emphasis: ['ذهن'] },
                            { id: 's02', text: 'عدد اول مثل لنگر عمل می‌کند.' },
                            { id: 's03', text: 'این نکته را بفرست برای دوستت.' },
                          ],
                          scenes: [
                            {
                              id: 'sc01',
                              segmentIds: ['s01'],
                              kind: 'clip',
                              shotKey: 'shot-01',
                              decoupage: {
                                setting: 'فروشگاه مینیاتوری گرم',
                                camera: 'کلوزآپ آهسته',
                                action: 'نگاه شخصیت به برچسب قیمت',
                                visualPrompt: 'shot01-clip clay figure looking at tag, no text',
                              },
                            },
                            {
                              id: 'sc02',
                              segmentIds: ['s02'],
                              kind: 'still',
                              shotKey: 'shot-02',
                              motion: 'kenburns-in',
                              decoupage: {
                                setting: 'میز چوبی',
                                camera: 'نمای بالا',
                                action: 'لنگر فلزی کوچک کنار برچسب',
                                visualPrompt: 'shot02-still miniature anchor on desk, no text',
                              },
                            },
                            {
                              id: 'sc03',
                              segmentIds: ['s03'],
                              kind: 'kinetic-text',
                              onScreenText: 'اثر لنگر',
                              decoupage: {
                                setting: 'پس‌زمینه کاغذی',
                                camera: 'ثابت',
                                action: 'نمایش تیتر نهایی',
                              },
                            },
                          ],
                          cta: 'بفرست برای دوستت',
                          caption: 'چطور اثر لنگر تصمیم خرید ما را تغییر می‌دهد؟',
                          hashtags: ['#باگ_ذهن', '#روانشناسی'],
                        },
                        coverSuggestion: {
                          template: 'paper-torn',
                          headline: 'چرا گران‌تر را\nانتخاب می‌کنی؟',
                          highlightWords: ['گران‌تر'],
                          badgeText: 'باگ ذهن #۴',
                          episodeLabel: 'قسمت ۴',
                          rawImagePrompt: 'cover-raw clay miniature figure, clean top 42%, no text',
                        },
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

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

      // 1. Configure Mock Flow MCP Server via /api/settings/flow-mcp and verify check-connection
      const mockServerScript = path.resolve(
        import.meta.dirname,
        '../../../../packages/providers/src/__tests__/mock-phase4-flow-server.mjs'
      );
      const setMcpRes = await fetch(`${baseUrl}/api/settings/flow-mcp`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          command: process.execPath,
          args: [mockServerScript, mockMediaDir, mockStateFile],
        }),
      });
      expect(setMcpRes.status).toBe(200);
      const setMcpJson = (await setMcpRes.json()) as { flowStatus: { mode: string } };
      expect(setMcpJson.flowStatus.mode).toBe('direct-mcp');

      const getMcpRes = await fetch(`${baseUrl}/api/settings/flow-mcp`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      expect(getMcpRes.status).toBe(200);
      const getMcpJson = (await getMcpRes.json()) as { command: string; source: string };
      expect(getMcpJson.source).toBe('settings');

      const connRes = await fetch(`${baseUrl}/api/flow/check-connection`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(connRes.status).toBe(200);
      const connJson = (await connRes.json()) as { status: { connected: boolean; creditsRemaining: number } };
      expect(connJson.status.connected).toBe(true);
      expect(connJson.status.creditsRemaining).toBe(900);

      // 2. Seed brand & create episode
      const seed = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'brands-seed', 'bugezehn.json'), 'utf8')
      );
      await fetch(`${baseUrl}/api/brands`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(seed),
      });

      const epRes = await fetch(`${baseUrl}/api/episodes`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ brandSlug: 'bugezehn', title: 'تله قیمت‌گذاری', slug: '04-anchoring' }),
      });
      expect(epRes.status).toBe(201);
      const epId = ((await epRes.json()) as { episode: { id: string } }).episode.id;

      // 3. Brief sources: reject video upload with 400; accept PNG & TXT
      const videoFd = new FormData();
      videoFd.append('file', new File([Buffer.from('fake-mp4')], 'ref.mp4', { type: 'video/mp4' }));
      const badVidRes = await fetch(`${baseUrl}/api/episodes/${epId}/brief/sources`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
        body: videoFd,
      });
      expect(badVidRes.status).toBe(400);

      const imgFd = new FormData();
      imgFd.append('file', new File([fs.readFileSync(samplePng)], 'ref.png', { type: 'image/png' }));
      const okImgRes = await fetch(`${baseUrl}/api/episodes/${epId}/brief/sources`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
        body: imgFd,
      });
      expect(okImgRes.status).toBe(201);
      const imgJson = (await okImgRes.json()) as { kind: string; storageKey: string };
      expect(imgJson.kind).toBe('image');

      const txtFd = new FormData();
      txtFd.append('file', new File([Buffer.from('خلاصه منبع متنی')], 'notes.txt', { type: 'text/plain' }));
      const okTxtRes = await fetch(`${baseUrl}/api/episodes/${epId}/brief/sources`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
        body: txtFd,
      });
      expect(okTxtRes.status).toBe(201);
      const txtJson = (await okTxtRes.json()) as { kind: string; title: string; content: string };
      expect(txtJson.kind).toBe('text');

      // 4. Save Brief & Generate + Revise Script
      const briefPayload = {
        mode: 'ai-brief',
        topic: 'تله قیمت‌گذاری',
        sourceTexts: [{ title: txtJson.title, content: txtJson.content }],
        sourceImageKeys: [imgJson.storageKey],
        visualMix: { preset: 'video-image-motion', videoCount: 1, imageCount: 1, motionCount: 1 },
      };
      const putBriefRes = await fetch(`${baseUrl}/api/episodes/${epId}/brief`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify(briefPayload),
      });
      expect(putBriefRes.status).toBe(200);

      const genRes = await fetch(`${baseUrl}/api/episodes/${epId}/script/generate`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      expect(genRes.status).toBe(200);
      const genJson = (await genRes.json()) as { script: { title: string }; coverProps: { rawImagePrompt: string } };
      expect(genJson.script.title).toBe('تله قیمت‌گذاری');
      expect(genJson.coverProps.rawImagePrompt).toContain('cover-raw');

      const revRes = await fetch(`${baseUrl}/api/episodes/${epId}/script/revise`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ feedback: 'عنوان اصلاح شود' }),
      });
      expect(revRes.status).toBe(200);
      const revJson = (await revRes.json()) as { script: Record<string, unknown> & { title: string; segments: Array<{ id: string; text: string }> } };
      expect(revJson.script.title).toBe('تله قیمت‌گذاری (اصلاح‌شده)');

      // 5. Gate 1 Approval -> Voice Config -> Gate-preserving minor narration edit -> Audio Upload -> Gate 2
      const gate1Res = await fetch(`${baseUrl}/api/episodes/${epId}/approve`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(gate1Res.status).toBe(200);

      const audioCfgRes = await fetch(`${baseUrl}/api/episodes/${epId}/audio-config`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ source: 'human', voice: 'Kore', tempo: 1.15, tonePreset: 'energetic' }),
      });
      expect(audioCfgRes.status).toBe(200);

      // Minor narration edit (same segment count/structure) preserves Gate 1
      const editedScript = {
        ...revJson.script,
        segments: revJson.script.segments.map((s, idx) =>
          idx === 0 ? { ...s, text: 'چرا ذهن ما در خرید فریب می‌خورد؟' } : s
        ),
      };
      const minorSaveRes = await fetch(`${baseUrl}/api/episodes/${epId}/script?narrationOnly=true`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify(editedScript),
      });
      expect(minorSaveRes.status).toBe(200);
      const minorSaveJson = (await minorSaveRes.json()) as { structureChanged: boolean; episode: { scriptApproved: boolean } };
      expect(minorSaveJson.structureChanged).toBe(false);
      expect(minorSaveJson.episode.scriptApproved).toBe(true);

      // Upload normalized human audio
      const audioFd = new FormData();
      audioFd.append('step', 'audio');
      audioFd.append('file', new File([fs.readFileSync(sampleWav)], 'voice.wav', { type: 'audio/wav' }));
      const uploadAudioRes = await fetch(`${baseUrl}/api/episodes/${epId}/assets`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
        body: audioFd,
      });
      expect(uploadAudioRes.status).toBe(201);

      const waitForStage = async () => {
        const start = Date.now();
        await runtime.pipeline.waitForRun(epId);
        const state = runtime.ctx.episodesRepo.parsePipelineState(runtime.ctx.episodesRepo.getById(epId)!);
        console.info('Pipeline stage', state.stage, Date.now() - start, 'ms');
        return state;
      };

      // 6. Gate 2 Approve -> Pipeline starts automatically, generates shot-01, pauses on shot-02 out-of-credits!
      const budgetUrl = `${baseUrl}/api/episodes/${epId}/budget`;
      expect((await fetch(budgetUrl, {
        method: 'PUT', headers: authHeaders, body: JSON.stringify({ limit: 15 }),
      })).status).toBe(200);
      const gate2Res = await fetch(`${baseUrl}/api/episodes/${epId}/audio/approve`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ autoBuild: true, review: true }),
      });
      expect(gate2Res.status).toBe(200);

      await waitForStage();

      const pausedDetail = await (
        await fetch(`${baseUrl}/api/episodes/${epId}`, {
          headers: { Authorization: `Bearer ${session.token}` },
        })
      ).json() as {
        episode: { pipelineState: { stage: string } };
        artifacts: Array<{ step: string; shotKey: string | null }>;
      };
      expect(pausedDetail.episode.pipelineState.stage).toBe('paused_for_flow');
      // shot-01 was generated before pause on shot-02
      expect(pausedDetail.artifacts.some((a) => a.step === 'assets' && a.shotKey === 'shot-01')).toBe(true);

      const callsBeforeResume = JSON.parse(fs.readFileSync(mockStateFile, 'utf8')).calls.length;

      // 7. Simulate operator switching Chrome Google account -> clear out-of-credits flag -> resume!
      const nextState = JSON.parse(fs.readFileSync(mockStateFile, 'utf8'));
      nextState.failPromptSubstring = null;
      nextState.creditsRemaining = 1000;
      fs.writeFileSync(mockStateFile, JSON.stringify(nextState, null, 2), 'utf8');

      await fetch(`${baseUrl}/api/flow/account-switched`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ accountLabel: 'flow-2', resumeNeedsReview: false, creditsRemaining: 1000 }),
      });

      const resumeRes = await fetch(`${baseUrl}/api/episodes/${epId}/pipeline/resume`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(resumeRes.status).toBe(202);
      expect((await waitForStage()).stage).toBe('storyboard');
      expect(runtime.ctx.artifactsRepo.getCurrent(epId, 'video')).toBeNull();
      const endpoint = `${baseUrl}/api/episodes/${epId}`;
      const patch = (key: string, value: object) => fetch(`${endpoint}/shots/${key}`, {
        method: 'PUT', headers: authHeaders, body: JSON.stringify(value),
      });
      const regenerate = (key: string) => fetch(`${endpoint}/shots/${key}/regenerate`, {
        method: 'POST', headers: authHeaders, body: JSON.stringify({ review: true }),
      });
      const current = (key: string) => runtime.ctx.artifactsRepo.getCurrent(epId, 'assets', key)!;
      const first = current('shot-01');
      expect((await patch('shot-01', { locked: true })).status).toBe(200);
      expect((await patch('shot-01', { prompt: 'blocked' })).status).toBe(409);
      expect((await regenerate('shot-01')).status).toBe(409);
      expect((await patch('shot-02', { versionId: first.id })).status).toBe(409);
      const render = await fetch(endpoint + '/storyboard/render', { method: 'POST', headers: authHeaders });
      expect(render.status).toBe(202);
      await waitForStage();

      const doneDetail = await (
        await fetch(`${baseUrl}/api/episodes/${epId}`, {
          headers: { Authorization: `Bearer ${session.token}` },
        })
      ).json() as {
        qaReport: { checks: { id: string; status: string; details: string }[] };
        episode: { pipelineState: { stage: string; active: boolean } };
        artifacts: Array<{ step: string; shotKey: string | null }>;
      };
      expect(doneDetail.episode.pipelineState.stage, JSON.stringify([doneDetail.episode.pipelineState, doneDetail.qaReport?.checks])).toBe('done');
      for (const id of ['reels_safe_zone', 'cover_safe_zone', 'av_sync', 'black_frames', 'subtitle_timing']) {
        const check = doneDetail.qaReport.checks.find(c => c.id === id);
        expect(check).toBeDefined();
        expect(check?.details, id).not.toContain('دادهٔ چیدمان موجود نیست');
        expect(check?.status).not.toBe('fail');
      }
      expect(doneDetail.episode.pipelineState.active).toBe(false);
      expect(doneDetail.artifacts.some((a) => a.step === 'assets' && a.shotKey === 'shot-01')).toBe(true);
      expect(doneDetail.artifacts.some((a) => a.step === 'assets' && a.shotKey === 'shot-02')).toBe(true);
      expect(doneDetail.artifacts.some((a) => a.step === 'assets' && a.shotKey === 'cover')).toBe(true);
      expect(doneDetail.artifacts.some((a) => a.step === 'cover')).toBe(true);
      expect(doneDetail.artifacts.some((a) => a.step === 'video')).toBe(true);
      expect(doneDetail.artifacts.some((a) => a.step === 'package')).toBe(true);

      // Verify shot-01 was NOT regenerated on resume (only shot-02 + cover)
      const callsAfterResume = JSON.parse(fs.readFileSync(mockStateFile, 'utf8')).calls;
      expect(callsAfterResume.length - callsBeforeResume).toBe(2);
      expect(callsAfterResume[0].max_credits).toBe(15);
      expect(await (await fetch(budgetUrl, { headers: authHeaders })).json())
        .toMatchObject({ limit: 15, remaining: 0, spent: 15, reserved: 0 });

      // 8. Single-shot regeneration: ONLY shot-02 hits Flow; shot-01 & cover remain cached via input_hash!
      const callsBeforeRegen = callsAfterResume.length;
      expect((await patch('shot-02', { prompt: 'edited-shot02-still' })).status).toBe(200);
      const regenRes = await fetch(`${baseUrl}/api/episodes/${epId}/shots/shot-02/regenerate`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(regenRes.status).toBe(202);
      expect((await waitForStage()).stage).toBe('done');

      const callsAfterRegen = JSON.parse(fs.readFileSync(mockStateFile, 'utf8')).calls;
      expect(callsAfterRegen.length - callsBeforeRegen).toBe(1);
      expect(callsAfterRegen[callsAfterRegen.length - 1].prompt).toContain('edited-shot02-still');
      const old = current('shot-02');
      expect((await regenerate('shot-02')).status).toBe(202);
      expect((await waitForStage()).stage).toBe('storyboard');
      expect(current('shot-01').id).toBe(first.id);
      expect(current('shot-02').storageKey).not.toBe(old.storageKey);
      const upload = new FormData();
      upload.append('step', 'assets');
      upload.append('shotKey', 'shot-02');
      upload.append('file', new Blob([fs.readFileSync(samplePng)]), 'manual.png');
      expect((await fetch(endpoint + '/assets', { method: 'POST', body: upload,
        headers: { Authorization: `Bearer ${session.token}` } })).status).toBe(201);
      expect(current('shot-02').storageKey).toContain('manual.png');
      expect((await patch('shot-02', { versionId: old.id })).status).toBe(200);
      expect(current('shot-02').storageKey).toBe(old.storageKey);
      const detail = await (await fetch(endpoint, { headers: authHeaders })).json() as {
        episode: { storyboard: Array<{ shotKey: string; credits: number }> };
      };
      const board = detail.episode.storyboard;
      expect(board).toEqual(expect.arrayContaining([
        expect.objectContaining({ shotKey: 'shot-01', locked: true, credits: 15 }),
        expect.objectContaining({ shotKey: 'shot-02', prompt: 'edited-shot02-still', credits: expect.any(Number) }),
      ]));
      expect((await patch('shot-01', { locked: false })).status).toBe(200);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
      await started.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 420_000); // Two full Remotion renders on CPU, including a cold bundle.
});
