import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  Play,
  ShieldCheck,
  Upload,
  Volume2,
} from 'lucide-react';
import type { AiProviderMode, EpisodeAudioConfig, Script } from '@studio/schema';
import type { ArtifactItem } from '../../api/client';

const VOICE_OPTIONS = ['Bodi', 'Kore', 'Aoede', 'Charon', 'Fenrir', 'Puck', 'Leda', 'Orus'];

const TONE_PRESETS: Array<{ id: string; label: string; prompt: string }> = [
  {
    id: 'energetic',
    label: 'پرانرژی و محاوره‌ای',
    prompt: 'لحن محاوره‌ای، گرم، پرانرژی و سریع مناسب ریلز فارسی',
  },
  {
    id: 'analytical',
    label: 'جدی و تحلیلی',
    prompt: 'لحن شفاف، مطمئن، مستند و تحلیلی به فارسی معیار',
  },
  {
    id: 'warm',
    label: 'آرام و داستانی',
    prompt: 'لحن آرام، صمیمی و قصه‌گو با مکث‌های طبیعی فارسی',
  },
  {
    id: 'dramatic',
    label: 'هیجانی و دراماتیک',
    prompt: 'لحن پرکشش، کنجکاوی‌برانگیز و دراماتیک با تأکید قوی روی کلمات کلیدی',
  },
];

import { BudgetPanel } from './BudgetPanel';

export const WizardStep3Voice: React.FC<{
  episodeId: string;
  script: Script;
  brandDefaultVoice: string;
  brandDefaultTempo: number;
  audioConfig: EpisodeAudioConfig;
  audioArtifact?: ArtifactItem;
  audioApproved: boolean;
  scriptApproved: boolean;
  aiMode?: AiProviderMode;
  normalizedPreview: string | null;
  busyTts: boolean;
  busyApprove: boolean;
  onChangeAudioConfig: (next: EpisodeAudioConfig) => void;
  onChangeSegmentText: (index: number, text: string) => void;
  onPreviewNormalized: () => void;
  onGenerateTts: () => void;
  onUploadHumanAudio: (file: File) => void;
  onSaveMinorNarration: () => void;
  onApproveGate2: (review: boolean) => void;
}> = ({
  episodeId,
  script,
  brandDefaultVoice,
  brandDefaultTempo,
  audioConfig,
  audioArtifact,
  audioApproved,
  scriptApproved,
  aiMode = 'api',
  normalizedPreview,
  busyTts,
  busyApprove,
  onChangeAudioConfig,
  onChangeSegmentText,
  onPreviewNormalized,
  onGenerateTts,
  onUploadHumanAudio,
  onSaveMinorNarration,
  onApproveGate2,
}) => {
  const effectiveVoice = audioConfig.voice ?? brandDefaultVoice;
  const effectiveTempo = audioConfig.tempo ?? brandDefaultTempo;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-3">
          <div>
            <h3 className="text-lg font-bold text-white">
              قدم ۳ — استودیوی صدا و تست شنیداری (دروازه ۲)
            </h3>
            <p className="text-xs text-slate-400">
              گوینده، سرعت و لحن مخصوص این قسمت را تنظیم کنید، بشنوید و هر بار خواستید بازتولید کنید.
            </p>
          </div>
          {audioApproved ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700 bg-emerald-950 px-3 py-1 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              صدا تأیید شد
            </span>
          ) : (
            <span className="rounded-full border border-amber-700 bg-amber-950 px-3 py-1 text-xs font-semibold text-amber-300">
              در انتظار تأیید صدا
            </span>
          )}
          {aiMode === 'agy' && (
            <span className="rounded-full border border-indigo-700/60 bg-indigo-950/70 px-3 py-1 text-[11px] text-indigo-200">
              تولید صدا (TTS) همچنان از Gemini API انجام می‌شود
            </span>
          )}
        </div>

        {/* Source Mode Switch */}
        <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-1">
          <button
            type="button"
            onClick={() => onChangeAudioConfig({ ...audioConfig, source: 'tts' })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              audioConfig.source === 'tts'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
            تولید با AI (TTS)
          </button>
          <button
            type="button"
            onClick={() => onChangeAudioConfig({ ...audioConfig, source: 'human' })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              audioConfig.source === 'human'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            آپلود ضبط انسانی
          </button>
        </div>
      </div>

      {!scriptApproved && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-700 bg-amber-950/60 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          ابتدا در قدم ۲ سناریو را تأیید کنید (دروازه ۱) تا دروازهٔ ساخت خودکار باز شود.
        </div>
      )}

      {audioConfig.source === 'tts' ? (
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Voice Selector */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                گویندهٔ این قسمت (Voice)
              </label>
              <div className="flex gap-2">
                <select
                  value={VOICE_OPTIONS.includes(effectiveVoice) ? effectiveVoice : '__custom'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom') {
                      onChangeAudioConfig({ ...audioConfig, voice: e.target.value });
                    }
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {VOICE_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                  <option value="__custom">سفارشی...</option>
                </select>
                <input
                  type="text"
                  dir="ltr"
                  value={effectiveVoice}
                  onChange={(e) => onChangeAudioConfig({ ...audioConfig, voice: e.target.value })}
                  placeholder="نام گوینده"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                />
              </div>
            </div>

            {/* Tempo Slider */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-300">
                  سرعت گفتار (`tempo`)
                </label>
                <span className="font-mono text-xs font-bold text-indigo-300" dir="ltr">
                  {effectiveTempo.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.85}
                max={1.35}
                step={0.01}
                value={effectiveTempo}
                onChange={(e) =>
                  onChangeAudioConfig({ ...audioConfig, tempo: Number(e.target.value) })
                }
                className="w-full accent-indigo-500"
              />
              <div className="flex justify-between text-[10px] text-slate-500" dir="ltr">
                <span>0.85x</span>
                <span>1.00x</span>
                <span>1.35x</span>
              </div>
            </div>
          </div>

          {/* Tone Presets */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-300">
              لحن و حال‌وهوای صدا (`tonePreset`)
            </label>
            <div className="flex flex-wrap gap-2">
              {TONE_PRESETS.map((tp) => (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() =>
                    onChangeAudioConfig({
                      ...audioConfig,
                      tonePreset: tp.id,
                      stylePrompt: tp.prompt,
                    })
                  }
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    audioConfig.tonePreset === tp.id
                      ? 'border-indigo-500 bg-indigo-600/30 text-indigo-100'
                      : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {tp.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => onChangeAudioConfig({ ...audioConfig, tonePreset: 'custom' })}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  audioConfig.tonePreset === 'custom'
                    ? 'border-indigo-500 bg-indigo-600/30 text-indigo-100'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                سفارشی
              </button>
            </div>
            <textarea
              rows={2}
              value={audioConfig.stylePrompt ?? ''}
              onChange={(e) =>
                onChangeAudioConfig({ ...audioConfig, stylePrompt: e.target.value })
              }
              placeholder="توضیح دقیق لحن گوینده (مثلاً: با مکث کوتاه بعد از سؤال اول، لحن صمیمی و شفاف)..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onGenerateTts}
              disabled={busyTts}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {busyTts ? 'در حال تولید صدا...' : 'ساخت و تست صدا (-14 LUFS)'}
            </button>
            <button
              type="button"
              onClick={onPreviewNormalized}
              className="rounded-xl bg-slate-800 px-3.5 py-2.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              مقایسه با متن نرمال‌شده
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <div>
            <div className="text-sm font-bold text-white">آپلود ضبط صدای انسانی</div>
            <p className="text-xs text-slate-400">
              فایل `.wav`، `.mp3` یا `.m4a` خود را آپلود کنید؛ سرور آن را خودکار به `-14 LUFS` نرمال‌سازی می‌کند.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-500">
            <Upload className="h-4 w-4" />
            انتخاب و آپلود فایل صدا
            <input
              type="file"
              accept="audio/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUploadHumanAudio(f);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>
        </div>
      )}

      {/* Audio Player */}
      {audioArtifact && (
        <div className="space-y-2 rounded-2xl border border-emerald-800/60 bg-emerald-950/20 p-4">
          <div className="flex items-center justify-between text-xs text-emerald-200">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <Volume2 className="h-4 w-4 text-emerald-400" />
              فایل صوتی فعلی آمادهٔ پخش
            </span>
            {audioArtifact.durationMs && (
              <span className="font-mono">
                مدت: {(audioArtifact.durationMs / 1000).toFixed(1)} ثانیه
              </span>
            )}
          </div>
          <audio
            key={audioArtifact.id}
            controls
            src={`${audioArtifact.url}?v=${encodeURIComponent(audioArtifact.id)}`}
            className="w-full"
          />
        </div>
      )}

      {/* Minor Narration Editing (Gate-preserving) */}
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-white">ویرایش جزئی متن نریشن</h4>
            <p className="text-[11px] text-slate-400">
              تغییر عبارت‌ها بدون تغییر تعداد بخش‌ها، دروازه ۱ و دکوپاژ را حفظ می‌کند. برای افزودن یا حذف صحنه به قدم ۲ برگردید.
            </p>
          </div>
          <button
            type="button"
            onClick={onSaveMinorNarration}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
          >
            ذخیره متن نریشن
          </button>
        </div>

        <div className="space-y-2">
          {script.segments.map((seg, idx) => (
            <div key={seg.id} className="flex items-center gap-2">
              <span className="w-10 font-mono text-xs text-slate-400" dir="ltr">
                {seg.id}
              </span>
              <input
                type="text"
                value={seg.text}
                onChange={(e) => onChangeSegmentText(idx, e.target.value)}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white"
              />
            </div>
          ))}
        </div>

        {normalizedPreview && (
          <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-emerald-200">
            <div className="mb-1 text-slate-400">متن نرمال‌شده برای تلفظ TTS:</div>
            {normalizedPreview}
          </div>
        )}
      </div>

      <BudgetPanel key={episodeId} id={episodeId} revision={audioArtifact?.id} />
      {/* Gate 2 Approval CTA */}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" onClick={() => onApproveGate2(true)}
          disabled={!scriptApproved || !audioArtifact || busyApprove}
          className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-40">
          تأیید صدا و ساخت رسانه‌ها برای بازبینی پیش از رندر
        </button>
        <button
          type="button"
          onClick={() => onApproveGate2(false)}
          disabled={!scriptApproved || !audioArtifact || busyApprove}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-900/30 hover:bg-emerald-500 disabled:opacity-40"
        >
          <ShieldCheck className="h-5 w-5" />
          {busyApprove
            ? 'در حال شروع خط تولید...'
            : 'صدا عالیه! تأیید و شروع ساخت خودکار ریلز (دروازه ۲)'}
        </button>
      </div>
    </div>
  );
};
