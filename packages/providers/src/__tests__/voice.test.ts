import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeminiTtsProvider } from '../tts.js';

const req = {
  text: 'آزمایش', model: 'test-model', voice: 'Kore', tempo: 1,
  outWavPath: 'unused.wav', outM4aPath: 'unused.m4a',
};

describe('voice generation failures', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('explains HTML responses without exposing markup or credentials', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const fetch = vi.fn().mockResolvedValue(new Response('<!DOCTYPE html>private', { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    await expect(new GeminiTtsProvider().synthesize(req)).rejects.toThrow(/صفحهٔ وب.*403/);
    expect(fetch.mock.calls[0][0]).not.toContain('test-key');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('processes simulated PCM and reports the transition to encoding', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-voice-'));
    const inlineData = { mimeType: 'audio/L16;rate=24000', data: Buffer.alloc(48000).toString('base64') };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      candidates: [{ content: { parts: [{ inlineData }] } }],
    })));
    const onAudioReceived = vi.fn();
    try {
      const result = await new GeminiTtsProvider().synthesize({
        ...req, onAudioReceived, signal: AbortSignal.timeout(30000),
        outWavPath: path.join(dir, 'test.wav'), outM4aPath: path.join(dir, 'test.m4a'),
      });
      expect(onAudioReceived).toHaveBeenCalledOnce();
      expect(result.durationMs).toBeGreaterThan(900);
      expect((await fs.readdir(dir)).sort()).toEqual(['test.m4a', 'test.wav']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }, 35000);

  it('forwards cancellation while waiting for Gemini', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubGlobal('fetch', (_url: string, { signal }: RequestInit) =>
      new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(signal!.reason))));
    const controller = new AbortController();
    const pending = new GeminiTtsProvider().synthesize({ ...req, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
