import React from 'react';
import {
  AlertTriangle,
  Mic,
  Play,
  LoaderCircle,
  AudioLines,
  RotateCcw,
  X,
  ShieldCheck,
  Upload,
  Volume2,
} from 'lucide-react';
import type { AiProviderMode, EpisodeAudioConfig, Script } from '@studio/schema';
import type { ArtifactItem, JobItem } from '../../api/client';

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
  voiceJob?: JobItem;
  sending: boolean;
  connectionLost: boolean;
  cancelling: boolean;
  audioError: string;
  audioReady: boolean;
  onCancel: () => void;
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
  busyTts, voiceJob, sending, connectionLost, cancelling, audioError, audioReady, onCancel,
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

  const [now, setNow] = React.useState(Date.now);
  const [playError, setPlayError] = React.useState(false);
  React.useEffect(() => {
    if (!busyTts) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busyTts]);
  React.useEffect(() => setPlayError(false), [audioArtifact?.id]);

  const tts = audioConfig.source === 'tts';
  const locked = busyTts || busyApprove;
  const elapsed = voiceJob && !sending ? Math.max(0, Math.floor((now - Date.parse(voiceJob.createdAt)) / 1000)) : 0;
  const active = voiceJob?.status === 'queued' || voiceJob?.status === 'running';
  const failed = tts && !busyTts && voiceJob?.status === 'failed';
  const message = voiceJob?.error || '';
  const failure = /Unexpected token.*<|DOCTYPE/i.test(message)
    ? 'به‌جای پاسخ Gemini یک صفحهٔ وب دریافت شد. اتصال و پراکسی سرور را بررسی کنید.'
    : /GEMINI_API_KEY/.test(message) ? 'کلید Gemini برای سرویس صدا تنظیم نشده است.'
    : message || 'سرویس صدا پاسخی نداد. دوباره تلاش کنید.';
  const words = script.segments.reduce((n, s) => n + s.text.split(/\s+/).filter(Boolean).length, 0);
  const invalid = script.segments.some(s => !s.text.trim()) || !effectiveVoice.trim();
  const status = cancelling ? 'در حال لغو درخواست…' : sending ? (tts ? 'ذخیرهٔ متن و تنظیمات…' : 'در حال بارگذاری و پردازش فایل…')
    : voiceJob?.status === 'queued' ? 'در صف ساخت صدا' : (voiceJob?.progressPct ?? 0) >= 80
    ? 'صدا دریافت شد، در حال تنظیم بلندی و ذخیرهٔ فایل…' : 'در انتظار صدای Gemini…';

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-indigo-950 p-3 text-indigo-300"><AudioLines /></span>
          <div>
            <h3 className="text-lg font-bold">استودیوی صدا</h3>
            <p className="text-xs text-slate-400">{words.toLocaleString('fa-IR')} کلمه · حدود {Math.round(words / (2.4 * effectiveTempo)).toLocaleString('fa-IR')} ثانیه با سرعت فعلی</p>
          </div>
        </div>
        <div className="flex rounded-xl border border-slate-700 bg-slate-950 p-1 text-xs font-semibold">
          {(['tts','human'] as const).map(source =>
            <button type="button" key={source} disabled={locked} aria-pressed={audioConfig.source === source}
              className="flex items-center gap-2 rounded-lg px-3 py-2 aria-pressed:bg-indigo-600 aria-pressed:text-white"
              onClick={() => onChangeAudioConfig({ ...audioConfig, source })}>
              {source === 'tts' ? <><Mic size={16}/>ساخت با هوش مصنوعی</> : <><Upload size={16}/>بارگذاری فایل</>}
            </button>)}
        </div>
      </header>
      {!scriptApproved && <p className="alert" role="alert">برای ساخت صدا ابتدا سناریو را در مرحلهٔ دوم تأیید کنید.</p>}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <fieldset disabled={locked} className="min-w-0 space-y-4">
          {tts ? <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold">تنظیم اجرا</h4>
              <span dir="ltr" className="text-xs text-slate-400">Gemini TTS{aiMode === 'agy' && ' · API'}</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-semibold text-slate-300">
                <span>گوینده</span>
                <input list="studio-voices" dir="ltr" value={effectiveVoice}
                  onChange={e => onChangeAudioConfig({ ...audioConfig, voice: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100" />
                <datalist id="studio-voices">{Array.from(new Set([brandDefaultVoice, ...VOICE_OPTIONS])).map(v => <option key={v} value={v} />)}</datalist>
              </label>
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                  <label htmlFor="voice-tempo">سرعت گفتار</label>
                  <button type="button" title="بازگشت به سرعت برند" dir="ltr" className="flex items-center gap-2 text-indigo-300"
                    onClick={() => onChangeAudioConfig({ ...audioConfig, tempo: brandDefaultTempo })}>
                    <RotateCcw size={13}/>{effectiveTempo.toFixed(2)}×
                  </button>
                </div>
                <input id="voice-tempo" dir="ltr" className="w-full accent-indigo-500" type="range" min={0.75} max={1.5} step={0.01}
                  value={effectiveTempo} onChange={e => onChangeAudioConfig({ ...audioConfig, tempo: Number(e.target.value) })}/>
                <div className="flex justify-between text-xs text-slate-400"><span>سریع‌تر</span><span>آهسته‌تر</span></div>
              </div>
            </div>
          {/* Tone Presets */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-300">
              لحن و حال‌وهوای صدا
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
                      ? 'border-indigo-500 bg-indigo-950 text-indigo-100'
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
                    ? 'border-indigo-500 bg-indigo-950 text-indigo-100'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                سفارشی
              </button>
            </div>
            <textarea
              aria-label="توضیحات لحن" rows={3}
              value={audioConfig.stylePrompt ?? ''}
              onChange={(e) =>
                onChangeAudioConfig({ ...audioConfig, tonePreset: 'custom', stylePrompt: e.target.value })
              }
              placeholder="توضیح دقیق لحن گوینده (مثلاً: با مکث کوتاه بعد از سؤال اول، لحن صمیمی و شفاف)..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-slate-100"
            />
          </div>


            {invalid && <p className="text-xs text-rose-300">نام گوینده و همهٔ بخش‌های نریشن را وارد کنید.</p>}
            <button type="button" disabled={!scriptApproved || invalid || locked} onClick={onGenerateTts}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 p-3 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-60">
              {busyTts ? <LoaderCircle className="animate-spin" size={19}/> : <Play size={18}/>}
              {busyTts ? 'در حال ساخت صدا…' : failed ? 'تلاش دوباره برای ساخت صدا' : audioArtifact ? 'ساخت و تست صدای جدید' : 'ساخت و تست صدا'}
            </button>
          </> : (
            <label className="flex cursor-pointer flex-col items-center gap-3 rounded-xl border border-dashed border-indigo-400 bg-indigo-950/40 p-6 text-sm">
              <Upload className="text-indigo-300"/><strong>انتخاب فایل صدای ضبط‌شده</strong>
              <span dir="ltr" className="text-xs text-slate-400">WAV · MP3 · M4A</span>
              <input type="file" accept=".wav,.mp3,.m4a" className="max-w-full text-xs"
                onChange={e => { const f = e.target.files?.[0]; if (f) onUploadHumanAudio(f); e.target.value = ''; }} />
            </label>
          )}
          </fieldset>

          {busyTts && <div className="space-y-2 rounded-xl bg-indigo-950 p-3 text-xs text-indigo-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong role="status">{status}</strong>
              {active && !sending && <span dir="ltr" className="font-mono">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2,'0')}</span>}
            </div>
            {connectionLost && <p role="alert">ارتباط با استودیو قطع شده است. وضعیت به‌صورت خودکار دوباره بررسی می‌شود.</p>}
            {elapsed >= 60 && <p>{voiceJob?.status === 'queued' ? 'درخواست هنوز در صف است. می‌توانید آن را لغو کنید.' : 'ساخت طولانی شده است. اگر پس از ۳ دقیقه پردازش کامل نشود، درخواست متوقف می‌شود.'}</p>}
            {active && <button type="button" disabled={cancelling} onClick={onCancel}
              className="flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-rose-300"><X size={15}/>لغو درخواست</button>}
          </div>}
          {(audioError || failed) && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-800 bg-rose-950 p-3 text-xs leading-6 text-rose-200">
            <AlertTriangle className="shrink-0" size={18}/>
            <div className="min-w-0 break-words"><b>{failed && !audioError ? 'ساخت صدا ناموفق بود' : 'خطا در استودیوی صدا'}</b>
              <p dir="auto">{audioError || failure}</p></div>
          </div>}
          {tts && !busyTts && voiceJob?.status === 'cancelled' && <p role="status" className="text-sm text-slate-300">درخواست ساخت صدا لغو شد.</p>}
          {audioArtifact && <div className="space-y-3 border-t border-slate-800 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <b role="status" className="flex items-center gap-2"><Volume2 size={17}/>
                {busyTts || !audioReady ? 'نسخهٔ قبلی صدا' : audioApproved ? 'صدای تأییدشده' : 'صدا آمادهٔ پخش است'}
              </b>
              {audioArtifact.durationMs && <span>{(audioArtifact.durationMs / 1000).toLocaleString('fa-IR', { maximumFractionDigits: 1 })} ثانیه</span>}
            </div>
            <audio key={audioArtifact.id} controls preload="metadata" className="w-full"
              onError={() => setPlayError(true)} onCanPlay={() => setPlayError(false)}
              src={audioArtifact.url + '?v=' + encodeURIComponent(audioArtifact.id)} />
            {playError && <p role="alert" className="text-xs text-rose-300">فایل صدا پخش نمی‌شود. اتصال و دسترسی به فایل را بررسی کنید.</p>}
          </div>}
        </section>

        <fieldset disabled={locked} className="min-w-0 space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold">متن نریشن</h4>
            <button type="button" onClick={onSaveMinorNarration} className="rounded-lg bg-indigo-950 px-3 py-2 text-xs font-bold text-indigo-300">ذخیرهٔ متن</button>
          </div>
          <p className="text-xs text-slate-400">ویرایش متن، دکوپاژ را حفظ می‌کند. هنگام ساخت صدا، متن خودکار ذخیره می‌شود.</p>
          <div className="max-h-[28rem] space-y-3 overflow-y-auto pe-1">
            {script.segments.map((seg, i) => <label key={seg.id} className="flex items-start gap-2">
              <span className="mt-2 min-w-7 text-center text-sm font-bold text-indigo-300">{(i + 1).toLocaleString('fa-IR')}</span>
              <textarea rows={2} className="min-w-0 flex-1 resize-y rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-sm leading-7 focus:border-indigo-500"
                value={seg.text} onChange={e => onChangeSegmentText(i, e.target.value)}/>
            </label>)}
          </div>
          {tts && <button type="button" className="text-xs font-semibold text-indigo-300" onClick={onPreviewNormalized}>نمایش متن آمادهٔ تلفظ</button>}
          {normalizedPreview && tts && <p className="rounded-xl bg-slate-950 p-3 text-sm leading-7">{normalizedPreview}</p>}
        </fieldset>
      </div>
      {audioArtifact && !audioReady && !busyTts && <p className="text-xs text-amber-200" role="status">برای تأیید، صدای جدید بسازید یا فایل صدا را بارگذاری کنید.</p>}
      <BudgetPanel key={episodeId} id={episodeId} revision={audioArtifact?.id} />
      {/* Gate 2 Approval CTA */}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" onClick={() => onApproveGate2(true)}
          disabled={!scriptApproved || !audioArtifact || locked || !audioReady || playError}
          className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-40">
          تأیید صدا و ساخت رسانه‌ها برای بازبینی پیش از رندر
        </button>
        <button
          type="button"
          onClick={() => onApproveGate2(false)}
          disabled={!scriptApproved || !audioArtifact || locked || !audioReady || playError}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-900/30 hover:bg-emerald-500 disabled:opacity-40"
        >
          <ShieldCheck className="h-5 w-5" />
          {busyApprove
            ? 'در حال شروع خط تولید...'
            : 'تأیید صدا و شروع ساخت خودکار ریلز'}
        </button>
      </div>
    </div>
  );
};
