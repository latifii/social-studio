import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { EpisodeBriefSchema, resolveBrandProfile } from '@studio/schema';
import { AgyCliClient, AgySessionManager } from '../agy-cli.js';
import { AgyScriptGenerator } from '../agy-script-gen.js';
import { AgyTranscribeProvider } from '../transcribe.js';

const execFileAsync = promisify(execFile);
const mockAgyScript = path.resolve(import.meta.dirname, './mock-agy-cli.mjs');
const presetsDir = path.resolve(import.meta.dirname, '../../../../presets');
const loadPreset = (name: string) =>
  JSON.parse(fs.readFileSync(path.join(presetsDir, `${name}.json`), 'utf8'));

function makeBrand() {
  return resolveBrandProfile(
    {
      slug: 'bugezehn',
      extends: 'preset:fa-edu-explainer',
      identity: {
        name: 'باگ ذهن',
        handle: '@bugezehn',
        language: 'fa',
        niche: 'خطاهای شناختی',
      },
    },
    loadPreset
  ).resolved;
}

describe('AgyCliClient, AgySessionManager, AgyScriptGenerator & AgyTranscribeProvider', () => {
  const tempDirs: string[] = [];
  const prevEnv = {
    MOCK_AGY_STATE_FILE: process.env.MOCK_AGY_STATE_FILE,
    MOCK_AGY_AUTH: process.env.MOCK_AGY_AUTH,
    MOCK_AGY_ECHO: process.env.MOCK_AGY_ECHO,
    MOCK_AGY_REPAIR_ONCE: process.env.MOCK_AGY_REPAIR_ONCE,
  };

  function makeStateFile() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-cli-test-'));
    tempDirs.push(dir);
    const stateFile = path.join(dir, 'state.json');
    process.env.MOCK_AGY_STATE_FILE = stateFile;
    return { dir, stateFile };
  }

  function readState(stateFile: string) {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8')) as {
      seq: number;
      runs: Array<{
        argv: string[];
        cwd: string;
        promptLength: number;
        conversationIdArg: string | null;
        conversationIdUsed: string;
        addDirs: string[];
        schemaExists: boolean;
      }>;
      cleanedIds: string[];
    };
  }

  afterEach(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('checkStatus reports authenticated and unauthenticated states accurately', async () => {
    makeStateFile();
    const client = new AgyCliClient({
      binaryPath: process.execPath,
      commandPrefixArgs: [mockAgyScript],
    });

    process.env.MOCK_AGY_AUTH = '1';
    const okStatus = await client.checkStatus();
    expect(okStatus.installed).toBe(true);
    expect(okStatus.authenticated).toBe(true);

    process.env.MOCK_AGY_AUTH = '0';
    const failStatus = await client.checkStatus();
    expect(failStatus.installed).toBe(true);
    expect(failStatus.authenticated).toBe(false);
    expect(failStatus.message).toContain('agy login');
  }, 20_000);

  it('runs large Persian payloads (>40KB) over stdin in isolated temp cwd and cleans up temp dir', async () => {
    const { stateFile } = makeStateFile();
    process.env.MOCK_AGY_ECHO = '1';

    const client = new AgyCliClient({
      binaryPath: process.execPath,
      commandPrefixArgs: [mockAgyScript],
      model: 'gemini-3.8-flash-high',
      effort: 'medium',
      timeoutSec: 60,
    });

    const bigPersianPrompt = 'سلام دنیا! '.repeat(4500); // > 45KB UTF-8
    const res = await client.runPrompt({
      prompt: bigPersianPrompt,
      jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    });

    expect(res.conversationId).toBe('conv-1');
    expect(res.usage?.totalTokens).toBe(1800);
    expect((res.structuredOutput as { len: number }).len).toBe(bigPersianPrompt.length);

    const state = readState(stateFile);
    expect(state.runs.length).toBe(1);
    const run = state.runs[0];
    expect(run.schemaExists).toBe(true);
    expect(run.argv).toContain('--input-format');
    expect(run.argv).toContain('stream-json');
    expect(run.argv).not.toContain('-p');
    expect(run.argv).not.toContain('--continue');
    expect(run.argv).toContain('--model');
    expect(run.argv).toContain('gemini-3.8-flash-high');
    expect(run.argv).toContain('--effort');
    expect(run.argv).toContain('medium');
    // Temp runDir must be cleaned up after completion
    expect(fs.existsSync(run.cwd)).toBe(false);
  }, 20_000);

  it('AgySessionManager fresh strategy never reuses sessions and auto-cleans every conversation', async () => {
    const { stateFile } = makeStateFile();
    process.env.MOCK_AGY_ECHO = '1';

    const client = new AgyCliClient({
      binaryPath: process.execPath,
      commandPrefixArgs: [mockAgyScript],
    });
    const manager = new AgySessionManager(client, {
      sessionStrategy: 'fresh',
      maxTurnsPerSession: 3,
      autoCleanupSessions: true,
    });

    await manager.runScoped('ep-1', { prompt: 'turn 1' });
    await manager.runScoped('ep-1', { prompt: 'turn 2' });
    await manager.runScoped('ep-2', { prompt: 'turn 3' });

    const state = readState(stateFile);
    expect(state.runs.map((r) => r.conversationIdArg)).toEqual([null, null, null]);
    expect(state.cleanedIds).toEqual(['conv-1', 'conv-2', 'conv-3']);

    const stats = manager.getStats();
    expect(stats.totalRuns).toBe(3);
    expect(stats.activeEpisodeSessions).toBe(0);
    expect(stats.cleanedConversations).toBe(3);
  }, 20_000);

  it('AgySessionManager per-episode strategy isolates episodes and rotates after maxTurnsPerSession', async () => {
    const { stateFile } = makeStateFile();
    process.env.MOCK_AGY_ECHO = '1';

    const client = new AgyCliClient({
      binaryPath: process.execPath,
      commandPrefixArgs: [mockAgyScript],
    });
    const manager = new AgySessionManager(client, {
      sessionStrategy: 'per-episode',
      maxTurnsPerSession: 2,
      autoCleanupSessions: true,
    });

    const rA1 = await manager.runScoped('ep-A', { prompt: 'A turn 1' });
    const rB1 = await manager.runScoped('ep-B', { prompt: 'B turn 1' });
    const rA2 = await manager.runScoped('ep-A', { prompt: 'A turn 2' });
    // Exceeds maxTurnsPerSession=2 -> rotates ep-A, cleans conv-1, starts fresh conv-4
    const rA3 = await manager.runScoped('ep-A', { prompt: 'A turn 3' });

    expect(rA1.conversationId).toBe('conv-1');
    expect(rB1.conversationId).toBe('conv-2');
    expect(rA2.conversationId).toBe('conv-1');
    expect(rA3.conversationId).toBe('conv-4');

    const state = readState(stateFile);
    expect(state.runs.map((r) => r.conversationIdArg)).toEqual([null, null, 'conv-1', null]);
    expect(state.cleanedIds).toEqual(['conv-1']);

    const resetRes = await manager.resetSessions();
    expect(resetRes.cleanedCount).toBe(2); // conv-2 (ep-B) and conv-4 (ep-A)
    expect(resetRes.activeEpisodeSessions).toBe(0);
  }, 20_000);

  it('AgyScriptGenerator generates, runs isolated 1x repair when invalid, and revises script', async () => {
    const { dir, stateFile } = makeStateFile();
    const imgPath = path.join(dir, 'ref.png');
    fs.writeFileSync(imgPath, Buffer.from('fake-png'));

    process.env.MOCK_AGY_REPAIR_ONCE = '1';

    const client = new AgyCliClient({
      binaryPath: process.execPath,
      commandPrefixArgs: [mockAgyScript],
    });
    const manager = new AgySessionManager(client, {
      sessionStrategy: 'per-episode',
      maxTurnsPerSession: 3,
      autoCleanupSessions: true,
    });
    const gen = new AgyScriptGenerator(manager);

    const brand = makeBrand();
    const brief = EpisodeBriefSchema.parse({
      mode: 'ai-brief',
      topic: 'اثر لنگر',
      sourceTexts: [],
      sourceImageKeys: ['brands/bugezehn/episodes/ep01/brief-sources/ref.png'],
      visualMix: { preset: 'video-image-motion', videoCount: 1, imageCount: 1, motionCount: 1 },
    });

    const genRes = await gen.generateFromBrief({
      episodeId: 'ep-99',
      brand,
      brief,
      sourceImages: [
        {
          mimeType: 'image/png',
          dataBase64: Buffer.from('fake-png').toString('base64'),
          filePath: imgPath,
        },
      ],
    });

    expect(genRes.provider).toBe('agy-cli');
    expect(genRes.repaired).toBe(true);
    expect(genRes.script.scenes.length).toBe(3);
    expect(genRes.usage?.totalTokens).toBe(3600); // 1800 initial + 1800 repair

    const stateAfterGen = readState(stateFile);
    expect(stateAfterGen.runs.length).toBe(2);
    expect(stateAfterGen.runs[0].addDirs).toContain(path.resolve(dir));
    // Repair run MUST be isolated (no conversationIdArg) and cleaned up immediately
    expect(stateAfterGen.runs[1].conversationIdArg).toBeNull();
    expect(stateAfterGen.cleanedIds).toContain('conv-2');

    // Revise reuses ep-99's session conv-1
    const revRes = await gen.reviseScript({
      episodeId: 'ep-99',
      brand,
      currentScript: genRes.script,
      currentCoverSuggestion: genRes.coverSuggestion,
      visualMix: brief.visualMix,
      feedback: 'عنوان اصلاح شود',
    });

    expect(revRes.provider).toBe('agy-cli');
    expect(revRes.script.title).toContain('اصلاح‌شده با AGY');
    const stateAfterRev = readState(stateFile);
    expect(stateAfterRev.runs[2].conversationIdArg).toBe('conv-1');
  }, 20_000);

  it('AgyTranscribeProvider aligns audio in an isolated session with --add-dir', async () => {
    const { dir, stateFile } = makeStateFile();
    const wavPath = path.join(dir, 'narration.wav');

    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2',
      '-ar',
      '48000',
      '-ac',
      '1',
      wavPath,
    ]);

    const client = new AgyCliClient({
      binaryPath: process.execPath,
      commandPrefixArgs: [mockAgyScript],
    });
    const manager = new AgySessionManager(client, {
      sessionStrategy: 'per-episode',
      maxTurnsPerSession: 3,
      autoCleanupSessions: true,
    });
    const provider = new AgyTranscribeProvider(manager);

    const tr = await provider.transcribe({
      audioPath: wavPath,
      scriptText: 'جمله اول\nجمله دوم\nجمله سوم',
      segmentCount: 3,
    });

    expect(tr.segments.length).toBe(3);
    expect(tr.durationMs).toBeGreaterThan(1500);

    const state = readState(stateFile);
    expect(state.runs.length).toBe(1);
    expect(state.runs[0].conversationIdArg).toBeNull();
    expect(state.runs[0].addDirs).toContain(path.resolve(dir));
    expect(state.cleanedIds).toContain('conv-1');
  }, 20_000);
});
