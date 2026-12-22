import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startStudioServer } from '../index.js';

describe('AI Provider Switching (Gemini API <-> Antigravity CLI agy) & Session Isolation', () => {
  it('toggles between api and agy modes, executes script gen/revise without Gemini HTTP, logs tokens, and resets sessions', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-ai-provider-test-'));
    const repoRoot = path.resolve(import.meta.dirname, '../../../..');
    const mockAgyScript = path.resolve(
      repoRoot,
      'packages/providers/src/__tests__/mock-agy-cli.mjs'
    );
    const mockStateFile = path.join(tmpDir, 'mock-agy-state.json');

    const prevStateFile = process.env.MOCK_AGY_STATE_FILE;
    const prevAuth = process.env.MOCK_AGY_AUTH;
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    process.env.MOCK_AGY_STATE_FILE = mockStateFile;
    process.env.MOCK_AGY_AUTH = '1';
    delete process.env.GEMINI_API_KEY;

    const originalFetch = globalThis.fetch;
    let geminiHttpCalls = 0;
    globalThis.fetch = (async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('generativelanguage.googleapis.com')) {
        geminiHttpCalls++;
        throw new Error('Gemini HTTP API must not be called while mode=agy');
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

      // 1. Default status: api mode, TTS permanently on gemini-api
      const initialRes = await fetch(`${baseUrl}/api/ai/status`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      expect(initialRes.status).toBe(200);
      const initialStatus = (await initialRes.json()) as {
        mode: string;
        ttsProvider: string;
      };
      expect(initialStatus.mode).toBe('api');
      expect(initialStatus.ttsProvider).toBe('gemini-api');

      // 2. Configure mock agy binary and switch mode -> 'agy'
      runtime.aiProviderManager.setCommandPrefixArgs([mockAgyScript]);
      const switchRes = await fetch(`${baseUrl}/api/settings/ai-provider`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          mode: 'agy',
          agyBinaryPath: process.execPath,
          sessionStrategy: 'per-episode',
          maxTurnsPerSession: 3,
          autoCleanupSessions: true,
        }),
      });
      expect(switchRes.status).toBe(200);
      const switchJson = (await switchRes.json()) as {
        status: { mode: string; agyInstalled: boolean };
      };
      expect(switchJson.status.mode).toBe('agy');
      expect(switchJson.status.agyInstalled).toBe(true);

      // 3. Live check connection
      const connRes = await fetch(`${baseUrl}/api/ai/check-connection`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(connRes.status).toBe(200);
      const connJson = (await connRes.json()) as {
        status: { agyAuthenticated: boolean };
      };
      expect(connJson.status.agyAuthenticated).toBe(true);

      // 4. Seed brand + create episode + generate & revise script via agy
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
        body: JSON.stringify({ brandSlug: 'bugezehn', title: 'اثر لنگر', slug: '01-anchor' }),
      });
      expect(epRes.status).toBe(201);
      const epId = ((await epRes.json()) as { episode: { id: string } }).episode.id;

      await fetch(`${baseUrl}/api/episodes/${epId}/brief`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          mode: 'ai-brief',
          topic: 'اثر لنگر در قیمت‌گذاری',
          sourceTexts: [],
          sourceImageKeys: [],
          visualMix: { preset: 'video-image-motion', videoCount: 1, imageCount: 1, motionCount: 1 },
        }),
      });

      const genRes = await fetch(`${baseUrl}/api/episodes/${epId}/script/generate`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      expect(genRes.status).toBe(200);
      const genJson = (await genRes.json()) as {
        provider: string;
        script: { title: string };
      };
      expect(genJson.provider).toBe('agy-cli');
      expect(genJson.script.title).toContain('(AGY)');

      const revRes = await fetch(`${baseUrl}/api/episodes/${epId}/script/revise`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ feedback: 'تیتر بهتر شود' }),
      });
      expect(revRes.status).toBe(200);
      const revJson = (await revRes.json()) as {
        provider: string;
        script: { title: string };
      };
      expect(revJson.provider).toBe('agy-cli');
      expect(revJson.script.title).toContain('اصلاح‌شده با AGY');
      expect(geminiHttpCalls).toBe(0);

      // 5. Verify agy_tokens cost ledger & live session stats
      const costReport = runtime.ctx.costLedgerRepo.getCostReport();
      const agyEntries = costReport.recent.filter((r) => r.provider === 'agy-cli');
      expect(agyEntries.length).toBe(2);
      expect(agyEntries[0].unitType).toBe('agy_tokens');
      expect(agyEntries[0].units).toBe(1800);

      // 6. Reset sessions explicitly
      const resetRes = await fetch(`${baseUrl}/api/ai/sessions/reset`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      expect(resetRes.status).toBe(200);
      const resetJson = (await resetRes.json()) as {
        cleanedCount: number;
        status: { sessions: { activeEpisodeSessions: number; cleanedConversations: number } };
      };
      expect(resetJson.cleanedCount).toBe(1);
      expect(resetJson.status.sessions.activeEpisodeSessions).toBe(0);

      // 7. Toggle back to 'api'
      const backRes = await fetch(`${baseUrl}/api/settings/ai-provider`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ mode: 'api' }),
      });
      expect(backRes.status).toBe(200);
      const backJson = (await backRes.json()) as { status: { mode: string } };
      expect(backJson.status.mode).toBe('api');
    } finally {
      globalThis.fetch = originalFetch;
      if (prevStateFile === undefined) delete process.env.MOCK_AGY_STATE_FILE;
      else process.env.MOCK_AGY_STATE_FILE = prevStateFile;
      if (prevAuth === undefined) delete process.env.MOCK_AGY_AUTH;
      else process.env.MOCK_AGY_AUTH = prevAuth;
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
      await started.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 60_000);
});
