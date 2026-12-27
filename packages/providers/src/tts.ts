import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface TtsSynthesizeRequest {
  signal?: AbortSignal;
  onAudioReceived?: () => void;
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

export async function probeAudioDurationMs(filePath: string, signal?: AbortSignal): Promise<number> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    filePath,
  ], { signal });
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
  signal?: AbortSignal;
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
  ], { signal: params.signal });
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
  ], { signal: params.signal });

  const durationMs = await probeAudioDurationMs(outM4aPath, params.signal);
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

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${req.model}:generateContent`;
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
        signal: req.signal,
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
      });
      const raw = await res.text();
      if (raw.trimStart().startsWith('<') || res.headers.get('content-type')?.includes('text/html')) {
        throw new Error(`سرویس صدای Gemini به‌جای دادهٔ صوتی صفحهٔ وب برگرداند (HTTP ${res.status}). دسترسی شبکه و پراکسی سرور به Gemini را بررسی کنید.`);
      }
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { parsed = null; }
      if (!parsed || typeof parsed !== 'object') {
        throw new Error(`پاسخ سرویس صدا قابل خواندن نیست (HTTP ${res.status}). دوباره تلاش کنید.`);
      }
      const data = parsed as {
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
      const hint = res.status === 429 ? 'سهمیه یا تعداد درخواست‌ها به حد مجاز رسیده است.'
        : [401, 403].includes(res.status) ? 'کلید و مجوز دسترسی به Gemini را بررسی کنید.'
        : 'درخواست ساخت صدا ناموفق بود.';
      throw new Error(`${hint} (HTTP ${res.status}) ${data.error?.message?.slice(0, 300) ?? ''}`);
    }

    const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!part?.inlineData?.data) {
      throw new Error('پاسخ Gemini فاقد صدا بود. متن و گوینده را بررسی کنید.');
    }

    req.signal?.throwIfAborted();
    req.onAudioReceived?.();
    const mimeType = part.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000';
    const audioBuf = Buffer.from(part.inlineData.data, 'base64');

    await fs.promises.mkdir(path.dirname(req.outWavPath), { recursive: true });
    const rawTmpPath = `${req.outWavPath}.raw.tmp`;

    try {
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
        ], { signal: req.signal });
      } else {
        await fs.promises.writeFile(`${rawTmpPath}.wav`, audioBuf);
      }

      const { durationMs } = await normalizeAudioFile({
        signal: req.signal,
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
      await Promise.all(['.wav', '.pcm'].map(ext =>
        fs.promises.rm(rawTmpPath + ext, { force: true }).catch(() => undefined)
      ));
    }
  }
}
