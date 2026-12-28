import fs from 'node:fs';
import path from 'node:path';
import { CaptionWord, ScriptSegment } from '@studio/schema';
import type { AgySessionManager } from './agy-cli.js';
import { extractJsonObject } from './script-gen.js';
import { probeAudioDurationMs, resolveGeminiApiKey } from './tts.js';

export const ALIGNMENT_VERSION = '2.0.0';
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
        required: ['id', 'start', 'end', 'text', 'words'],
        properties: {
          id: { type: ['integer', 'string'] },
          start: { type: 'number' },
          end: { type: 'number' },
          text: { type: 'string' },
          words: { type: 'array', items: {
            type: 'object', required: ['start','end'],
            properties: { start: { type: 'number' }, end: { type: 'number' } },
          } },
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
  words?: { start: number; end: number }[];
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

function alignmentRequest(count: number) {
  return `Listen carefully to this Persian narration audio. Return exactly ${count} segments, one per reference line in order. Copy the reference spelling. For each segment return words with one absolute start and end time in seconds per whitespace-separated reference word, including numbers. Keep ZWNJ within a word. Measure actual speech onsets and offsets. Preserve leading silence, pauses and breaths as gaps. Never estimate from text length, force a zero start or stretch to the file end. If audio is inaccessible return an empty segments array.`;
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
    { "id": 1, "start": 0.42, "end": 1.4, "text": "سلام دنیا", "words": [{"start":0.42,"end":0.81},{"start":0.9,"end":1.4}] }
  ]
}
${alignmentRequest(targetSegCount)}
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
      segments?: Array<{ id?: number | string; start: number; end: number; text: string; words?: TranscriptSegment['words'] }>;
    };

    const segments = normalizeTranscriptSegments(parsed.segments, durationSeconds);
    return { durationMs, model, segments };
  }
}

function normalizeTranscriptSegments(
  rawSegments: Array<{ id?: number | string; start: number; end: number; text: string; words?: TranscriptSegment['words'] }> | undefined,
  durationSeconds: number
): TranscriptSegment[] {
  return (rawSegments ?? []).map((s, idx) => ({
    id: s.id ?? idx + 1,
    startSec: Math.max(0, Number(s.start) || 0),
    endSec: Math.min(durationSeconds, Math.max(Number(s.start) || 0, Number(s.end) || 0)),
    text: String(s.text ?? ''),
    words: s.words,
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
      alignmentRequest(targetSegCount),
      'Return ONLY valid JSON with this structure:',
      '{',
      `  "durationSeconds": ${durationSeconds.toFixed(2)},`,
      '  "segments": [',
      '    { "id": 1, "start": 0.42, "end": 1.4, "text": "سلام دنیا", "words": [{"start":0.42,"end":0.81},{"start":0.9,"end":1.4}] }',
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
      segments?: Array<{ id?: number | string; start: number; end: number; text: string; words?: TranscriptSegment['words'] }>;
    };

    const segments = normalizeTranscriptSegments(parsed.segments, durationSeconds);
    return {
      durationMs,
      model: params.model || this.id,
      segments,
    };
  }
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

  // A missing audio transcript used to silently produce a text-only timeline.
  if (transcriptSegments.length !== scriptSegments.length) {
    throw new Error('تعداد بخش‌های صوتی با متن هماهنگ نیست. دسترسی به فایل صدا را بررسی و تطبیق را تکرار کنید.');
  }
  const out: CaptionWord[] = [];
  for (let i = 0; i < scriptSegments.length; i++) {
    const seg = scriptSegments[i];
    const speech = transcriptSegments[i];
    const range = { startMs: Math.round(speech.startSec * 1000), endMs: Math.round(speech.endSec * 1000) };
    const words = seg.text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    if (!Array.isArray(speech.words) || speech.words.length !== words.length) {
      throw new Error('تعداد زمان‌های کلمات در بخش ' + seg.id + ' با متن نمی‌خواند.');
    }
    const emphasisSet = new Set((seg.emphasis ?? []).map((e) => e.trim()));
    for (let j = 0; j < words.length; j++) {
      const timing = speech.words[j];
      const wStart = Math.round(timing?.start * 1000);
      const wEnd = Math.round(timing?.end * 1000);
      if (!Number.isFinite(wStart) || !Number.isFinite(wEnd) || wStart < (out.at(-1)?.endMs ?? 0)
          || wEnd <= wStart || wEnd > totalDurationMs || wStart < range.startMs - 100 || wEnd > range.endMs + 100) {
        throw new Error('زمان نامعتبر یا هم‌پوشان در بخش ' + seg.id + '، واژهٔ ' + (j + 1));
      }
      const cleanWord = words[j].replace(/[،؛؟!.:«»"]/g, '');
      const isEmphasized = emphasisSet.has(words[j]) || emphasisSet.has(cleanWord);
      out.push({
        text: words[j],
        startMs: wStart,
        endMs: wEnd,
        segmentId: seg.id,
        ...(isEmphasized ? { emphasis: true } : {}),
      });
    }
  }

  return out;
}
