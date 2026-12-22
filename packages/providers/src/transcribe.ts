import fs from 'node:fs';
import path from 'node:path';
import { CaptionWord, ScriptSegment } from '@studio/schema';
import type { AgySessionManager } from './agy-cli.js';
import { extractJsonObject } from './script-gen.js';
import { probeAudioDurationMs, resolveGeminiApiKey } from './tts.js';

export const ALIGNMENT_VERSION = '1.0.0';
export const DEFAULT_TRANSCRIBE_MODEL = 'gemini-3.8-flash';

export const TRANSCRIBE_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['durationSeconds', 'segments'],
  properties: {
    durationSeconds: { type: 'number' },
    segments: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'start', 'end', 'text'],
        properties: {
          id: { type: ['integer', 'string'] },
          start: { type: 'number' },
          end: { type: 'number' },
          text: { type: 'string' },
        },
      },
    },
  },
};

export interface TranscriptSegment {
  id: number | string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface TranscribeResult {
  durationMs: number;
  model: string;
  segments: TranscriptSegment[];
}

export interface TranscribeProvider {
  readonly id: string;
  transcribe(params: {
    audioPath: string;
    scriptText: string;
    segmentCount?: number;
    model?: string;
  }): Promise<TranscribeResult>;
}

export class GeminiTranscribeProvider implements TranscribeProvider {
  public readonly id = 'gemini-transcribe';

  public async transcribe(params: {
    audioPath: string;
    scriptText: string;
    segmentCount?: number;
    model?: string;
  }): Promise<TranscribeResult> {
    const apiKey = resolveGeminiApiKey();
    const model = params.model || DEFAULT_TRANSCRIBE_MODEL;
    const durationMs = await probeAudioDurationMs(params.audioPath);
    const durationSeconds = durationMs / 1000;

    const audioB64 = (await fs.promises.readFile(params.audioPath)).toString('base64');
    const ext = path.extname(params.audioPath).toLowerCase();
    const mimeType = ext === '.m4a' ? 'audio/mp4' : ext === '.mp3' ? 'audio/mpeg' : 'audio/wav';
    const targetSegCount = params.segmentCount ?? 10;

    const prompt = `Listen carefully to this Persian narration audio (total duration: ${durationSeconds.toFixed(2)} seconds).
Return ONLY valid JSON (no markdown fences) with this exact structure:
{
  "durationSeconds": ${durationSeconds.toFixed(2)},
  "segments": [
    { "id": 1, "start": 0.0, "end": 3.2, "text": "..." }
  ]
}
Break the narration into ${targetSegCount} tight segments aligned to the reference script sentences/beats covering the ENTIRE audio from 0.00 to ${durationSeconds.toFixed(2)} with exact spoken timestamps matching when each phrase is heard.
Reference Persian script:
${params.scriptText}`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ inlineData: { mimeType, data: audioB64 } }, { text: prompt }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      }),
    });

    const data = (await res.json()) as {
      error?: unknown;
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    if (!res.ok) {
      throw new Error(`Gemini transcribe error (${res.status}): ${JSON.stringify(data.error ?? data)}`);
    }

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawText) as {
      segments?: Array<{ id?: number | string; start: number; end: number; text: string }>;
    };

    const segments = normalizeTranscriptSegments(parsed.segments, durationSeconds);
    return { durationMs, model, segments };
  }
}

function normalizeTranscriptSegments(
  rawSegments: Array<{ id?: number | string; start: number; end: number; text: string }> | undefined,
  durationSeconds: number
): TranscriptSegment[] {
  return (rawSegments ?? []).map((s, idx) => ({
    id: s.id ?? idx + 1,
    startSec: Math.max(0, Number(s.start) || 0),
    endSec: Math.min(durationSeconds, Math.max(Number(s.start) || 0, Number(s.end) || 0)),
    text: String(s.text ?? ''),
  }));
}

export class AgyTranscribeProvider implements TranscribeProvider {
  public readonly id = 'agy-transcribe';

  constructor(private readonly sessionManager: AgySessionManager) {}

  public async transcribe(params: {
    audioPath: string;
    scriptText: string;
    segmentCount?: number;
    model?: string;
  }): Promise<TranscribeResult> {
    const absAudioPath = path.resolve(params.audioPath);
    const durationMs = await probeAudioDurationMs(absAudioPath);
    const durationSeconds = durationMs / 1000;
    const targetSegCount = params.segmentCount ?? 10;

    const prompt = [
      'Do NOT run shell commands or modify any files. Only read the audio file below using read_file and return ONLY valid JSON matching the required schema.',
      `Audio file path: ${absAudioPath}`,
      `Total audio duration: ${durationSeconds.toFixed(2)} seconds.`,
      `Listen carefully to this Persian narration audio and break it into ${targetSegCount} tight segments aligned to the reference script sentences/beats covering the ENTIRE audio from 0.00 to ${durationSeconds.toFixed(2)} with exact spoken timestamps matching when each phrase is heard.`,
      'Return ONLY valid JSON with this structure:',
      '{',
      `  "durationSeconds": ${durationSeconds.toFixed(2)},`,
      '  "segments": [',
      '    { "id": 1, "start": 0.0, "end": 3.2, "text": "..." }',
      '  ]',
      '}',
      'Reference Persian script:',
      params.scriptText,
    ].join('\n');

    const res = await this.sessionManager.runIsolated({
      prompt,
      jsonSchema: TRANSCRIBE_JSON_SCHEMA,
      addDirs: [path.dirname(absAudioPath)],
    });

    const parsed = (
      res.structuredOutput && typeof res.structuredOutput === 'object'
        ? res.structuredOutput
        : JSON.parse(extractJsonObject(res.text) || '{}')
    ) as {
      segments?: Array<{ id?: number | string; start: number; end: number; text: string }>;
    };

    const segments = normalizeTranscriptSegments(parsed.segments, durationSeconds);
    return {
      durationMs,
      model: params.model || this.id,
      segments,
    };
  }
}

function normalizeForMatch(text: string): string[] {
  return text
    .replace(/\u200C/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Aligns spoken transcript timestamps onto the canonical Script.segments words.
 * Never alters Persian script spelling (prevents ASR typos in captions).
 */
export function alignTranscriptToScript(
  scriptSegments: ScriptSegment[],
  transcriptSegments: TranscriptSegment[],
  totalDurationMs: number
): CaptionWord[] {
  if (scriptSegments.length === 0) return [];

  // Build ordered timeline intervals from transcript segments, falling back cleanly if counts differ
  const validTranscript = [...transcriptSegments]
    .filter((s) => s.endSec > s.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  const segmentRanges: Array<{ startMs: number; endMs: number }> = [];

  if (validTranscript.length === scriptSegments.length) {
    for (const ts of validTranscript) {
      segmentRanges.push({
        startMs: Math.round(ts.startSec * 1000),
        endMs: Math.round(ts.endSec * 1000),
      });
    }
  } else if (validTranscript.length > 0) {
    // Sequence-align cumulative word ratios over transcript word timeline
    const trWordsTimed: Array<{ startMs: number; endMs: number }> = [];
    for (const ts of validTranscript) {
      const words = normalizeForMatch(ts.text);
      const count = Math.max(1, words.length);
      const startMs = ts.startSec * 1000;
      const dur = Math.max(100, (ts.endSec - ts.startSec) * 1000);
      for (let i = 0; i < count; i++) {
        trWordsTimed.push({
          startMs: startMs + (dur * i) / count,
          endMs: startMs + (dur * (i + 1)) / count,
        });
      }
    }

    const scriptWordCounts = scriptSegments.map((s) => Math.max(1, s.text.trim().split(/\s+/).length));
    const totalScriptWords = scriptWordCounts.reduce((a, b) => a + b, 0);
    let cursor = 0;

    for (let i = 0; i < scriptSegments.length; i++) {
      const ratioStart = cursor / totalScriptWords;
      cursor += scriptWordCounts[i];
      const ratioEnd = cursor / totalScriptWords;
      const idxStart = Math.min(trWordsTimed.length - 1, Math.floor(ratioStart * trWordsTimed.length));
      const idxEnd = Math.min(
        trWordsTimed.length - 1,
        Math.max(idxStart, Math.ceil(ratioEnd * trWordsTimed.length) - 1)
      );
      segmentRanges.push({
        startMs: Math.round(trWordsTimed[idxStart].startMs),
        endMs: Math.round(trWordsTimed[idxEnd].endMs),
      });
    }
  } else {
    // Pure proportional fallback across totalDurationMs
    const counts = scriptSegments.map((s) => Math.max(1, s.text.trim().split(/\s+/).length));
    const total = counts.reduce((a, b) => a + b, 0);
    let acc = 0;
    for (const c of counts) {
      const startMs = Math.round((acc / total) * totalDurationMs);
      acc += c;
      const endMs = Math.round((acc / total) * totalDurationMs);
      segmentRanges.push({ startMs, endMs });
    }
  }

  // Distribute word-level timestamps within each aligned segment by character weight
  const out: CaptionWord[] = [];
  for (let i = 0; i < scriptSegments.length; i++) {
    const seg = scriptSegments[i];
    const range = segmentRanges[i];
    const words = seg.text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    const emphasisSet = new Set((seg.emphasis ?? []).map((e) => e.trim()));
    const weights = words.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const segDuration = Math.max(words.length * 80, range.endMs - range.startMs);

    let wAcc = 0;
    for (let j = 0; j < words.length; j++) {
      const wStart = Math.round(range.startMs + (wAcc / totalWeight) * segDuration);
      wAcc += weights[j];
      const wEnd = Math.round(range.startMs + (wAcc / totalWeight) * segDuration);
      const cleanWord = words[j].replace(/[،؛؟!.:«»"]/g, '');
      const isEmphasized = emphasisSet.has(words[j]) || emphasisSet.has(cleanWord);
      out.push({
        text: words[j],
        startMs: wStart,
        endMs: Math.max(wStart + 40, wEnd),
        segmentId: seg.id,
        ...(isEmphasized ? { emphasis: true } : {}),
      });
    }
  }

  return out;
}
