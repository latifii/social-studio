import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface TtsSynthesizeRequest {
  text: string;
  model: string;
  voice: string;
  tempo: number;
  stylePrompt?: string;
  loudnessLufs?: number;
  outWavPath: string;
  outM4aPath: string;
}

export interface TtsSynthesizeResult {
  wavPath: string;
  m4aPath: string;
  durationMs: number;
  mimeType: string;
  charCount: number;
}

export interface TtsProvider {
  readonly id: string;
  synthesize(req: TtsSynthesizeRequest): Promise<TtsSynthesizeResult>;
}

export function resolveGeminiApiKey(): string {
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey) return envKey;

  if (process.env.ALLOW_FLOW_KEY_FALLBACK !== 'false') {
    const keyPath = path.join(os.homedir(), '.flow-mcp', 'gemini-key');
    if (fs.existsSync(keyPath)) {
      const fileKey = fs.readFileSync(keyPath, 'utf8').trim();
      if (fileKey) return fileKey;
    }
  }

  throw new Error('Missing GEMINI_API_KEY in environment (and no fallback key found)');
}

export async function probeAudioDurationMs(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    filePath,
  ]);
  const sec = Number(stdout.trim());
  if (!Number.isFinite(sec) || sec <= 0) {
    throw new Error(`Invalid audio duration from ffprobe for ${filePath}: "${stdout}"`);
  }
  return Math.round(sec * 1000);
}

/**
 * Applies optional tempo + EBU R128 loudness normalization (-14 LUFS, -1 dBTP)
 * and outputs both WAV (48kHz) and M4A (AAC 192k).
 */
export async function normalizeAudioFile(params: {
  inputPath: string;
  outWavPath: string;
  outM4aPath: string;
  tempo?: number;
  loudnessLufs?: number;
}): Promise<{ durationMs: number }> {
  const { inputPath, outWavPath, outM4aPath, tempo = 1, loudnessLufs = -14 } = params;
  await fs.promises.mkdir(path.dirname(outWavPath), { recursive: true });
  await fs.promises.mkdir(path.dirname(outM4aPath), { recursive: true });

  const filters: string[] = [];
  if (tempo && Math.abs(tempo - 1) > 0.001) {
    filters.push(`atempo=${tempo}`);
  }
  filters.push(`loudnorm=I=${loudnessLufs}:TP=-1:LRA=11`);
  const filterChain = filters.join(',');

  // Produce normalized WAV (only replace inputPath safely via temp file if input === outWavPath)
  const tempWav = `${outWavPath}.norm.tmp.wav`;
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    inputPath,
    '-filter:a',
    filterChain,
    '-ar',
    '48000',
    '-ac',
    '1',
    tempWav,
  ]);
  await fs.promises.rename(tempWav, outWavPath);

  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    outWavPath,
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    outM4aPath,
  ]);

  const durationMs = await probeAudioDurationMs(outM4aPath);
  return { durationMs };
}

export class GeminiTtsProvider implements TtsProvider {
  public readonly id = 'gemini-tts';

  public async synthesize(req: TtsSynthesizeRequest): Promise<TtsSynthesizeResult> {
    const apiKey = resolveGeminiApiKey();
    const styleDirective =
      req.stylePrompt?.trim() ||
      'Natural, confident, well-paced conversational rhythm in Persian — engaging, warm, and clear.';

    const systemText = [
      'You are a professional Persian voice-over narrator.',
      `Delivery style & tone: ${styleDirective}`,
      'CRITICAL: Speak ONLY the exact text provided in the user message verbatim in Persian. Do NOT read, repeat, translate, or announce these instructions or the tone description.',
    ].join('\n');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${req.model}:generateContent?key=${apiKey}`;
    const speechGenerationConfig = {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: req.voice },
        },
      },
    };

    const callTtsApi = async (includeSystemInstruction: boolean) => {
      const body: Record<string, unknown> = {
        contents: [{ role: 'user', parts: [{ text: req.text }] }],
        generationConfig: speechGenerationConfig,
      };
      if (includeSystemInstruction) {
        body.systemInstruction = { parts: [{ text: systemText }] };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        error?: { message?: string; status?: string };
        candidates?: Array<{
          content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
        }>;
      };
      return { res, data };
    };

    let { res, data } = await callTtsApi(true);
    if (!res.ok && res.status === 400) {
      const errMsg = JSON.stringify(data.error ?? data).toLowerCase();
      if (
        errMsg.includes('systeminstruction') ||
        errMsg.includes('system_instruction') ||
        errMsg.includes('developer instruction')
      ) {
        // Fallback: send pure transcript only (never inject stylePrompt into spoken text)
        ({ res, data } = await callTtsApi(false));
      }
    }

    if (!res.ok) {
      throw new Error(`Gemini TTS error (${res.status}): ${JSON.stringify(data.error ?? data)}`);
    }

    const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!part?.inlineData?.data) {
      throw new Error('Gemini TTS returned no inlineData audio');
    }

    const mimeType = part.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000';
    const audioBuf = Buffer.from(part.inlineData.data, 'base64');

    await fs.promises.mkdir(path.dirname(req.outWavPath), { recursive: true });
    const rawTmpPath = `${req.outWavPath}.raw.tmp`;

    if (mimeType.includes('L16') || mimeType.includes('pcm')) {
      const rateMatch = mimeType.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const pcmPath = `${rawTmpPath}.pcm`;
      await fs.promises.writeFile(pcmPath, audioBuf);
      await execFileAsync('ffmpeg', [
        '-y',
        '-f',
        's16le',
        '-ar',
        String(sampleRate),
        '-ac',
        '1',
        '-i',
        pcmPath,
        `${rawTmpPath}.wav`,
      ]);
      await fs.promises.rm(pcmPath, { force: true });
    } else {
      await fs.promises.writeFile(`${rawTmpPath}.wav`, audioBuf);
    }

    try {
      const { durationMs } = await normalizeAudioFile({
        inputPath: `${rawTmpPath}.wav`,
        outWavPath: req.outWavPath,
        outM4aPath: req.outM4aPath,
        tempo: req.tempo,
        loudnessLufs: req.loudnessLufs ?? -14,
      });

      return {
        wavPath: req.outWavPath,
        m4aPath: req.outM4aPath,
        durationMs,
        mimeType,
        charCount: req.text.length,
      };
    } finally {
      await fs.promises.rm(`${rawTmpPath}.wav`, { force: true });
    }
  }
}
