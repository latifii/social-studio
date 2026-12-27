import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Image as ImageIcon,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AiProviderMode,
  CoverProps,
  CoverTemplateId,
  SceneKind,
  Script,
  StillMotion,
  VisualMix,
} from '@studio/schema';

import { MixControls, mixTotal } from './MixControls';

function SceneMixEditor({ initial, apply }: { initial: VisualMix; apply: (mix: VisualMix) => Promise<void> }) {
  const [mix, setMix] = useState(initial);
  const [pending, setPending] = useState(false);
  const total = mixTotal(mix);
  const changed = mix.videoCount !== initial.videoCount || mix.imageCount !== initial.imageCount ||
    mix.motionCount !== initial.motionCount;
  return <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h4 className="text-sm font-bold">ترکیب سکانس‌ها · {total.toLocaleString('fa-IR')} سکانس</h4>
        <p className="mt-1 text-xs text-slate-400">فقط تصویر و دکوپاژ تغییر می‌کند. نریشن، کپشن و کاور حفظ می‌شوند.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {changed && <button type="button" className="text-xs text-slate-300" onClick={() => setMix(initial)}>بازنشانی</button>}
        <button type="button" disabled={!total || !changed || Math.max(mix.videoCount, mix.imageCount, mix.motionCount) > 20}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
          onClick={async () => {
            setPending(true);
            try { await apply(mix); } finally { setPending(false); }
          }}>
          <Sparkles size={16} />{pending ? 'در حال تنظیم سکانس‌ها…' : 'تنظیم سکانس‌ها با هوش مصنوعی'}
        </button>
      </div>
    </div>
    <MixControls mix={mix} onChange={setMix} />
  </section>;
}

function estimateSceneDurationSec(
  scene: Script['scenes'][number],
  linkedSegments: Script['segments']
): { sec: number; isTarget: boolean } {
  const target = scene.decoupage?.targetDurationSec;
  if (typeof target === 'number' && Number.isFinite(target) && target > 0) {
    return { sec: Math.round(target * 10) / 10, isTarget: true };
  }
  const words = linkedSegments
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
  const est = Math.max(2, Math.round(words / 2.4));
  return { sec: est, isTarget: false };
}

export const WizardStep2Review: React.FC<{
  episodeId: string;
  script: Script;
  hashtagsText: string;
  coverProps: CoverProps;
  formatId: string;
  scriptApproved: boolean;
  aiMode?: AiProviderMode;
  revising: boolean;
  onChangeScript: (next: Script) => void;
  onChangeHashtagsText: (next: string) => void;
  onChangeCoverProps: (next: CoverProps) => void;
  onChangeFormat: (nextFormat: string) => void;
  onSaveDraft: () => Promise<boolean>;
  onReviseWithAi: (feedback: string, sceneMix?: VisualMix) => Promise<void>;
  onApproveGate1: () => Promise<void>;
  onOpenCoverStudio: (episodeId: string) => void;
}> = ({
  episodeId,
  script,
  hashtagsText,
  coverProps,
  formatId,
  scriptApproved,
  aiMode = 'api',
  revising,
  onChangeScript,
  onChangeHashtagsText,
  onChangeCoverProps,
  onChangeFormat,
  onSaveDraft,
  onReviseWithAi,
  onApproveGate1,
  onOpenCoverStudio,
}) => {
  const [feedback, setFeedback] = useState('');
  const mix: VisualMix = {
    preset: 'custom',
    videoCount: script.scenes.filter(s => s.kind === 'clip').length,
    imageCount: script.scenes.filter(s => s.kind === 'still').length,
    motionCount: script.scenes.filter(s => s.kind === 'kinetic-text' || s.kind === 'title-card').length,
  };

  async function handleReviseSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!feedback.trim()) return;
    await onReviseWithAi(feedback.trim());
    setFeedback('');
  }

  return (
    <fieldset disabled={revising} aria-busy={revising} className="min-w-0 space-y-6">
      {/* Header & Gate 1 Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-100">
              بازبینی سناریو و کاور
            </h3>
            <p className="text-xs text-slate-400">
              متن نریشن، دکوپاژ سکانس‌ها و مشخصات کاور را مستقیم ویرایش کنید یا به AI دستور اصلاح بدهید.
            </p>
          </div>
          {scriptApproved ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700 bg-emerald-950 px-3 py-1 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              سناریو تأیید شد
            </span>
          ) : (
            <span className="rounded-full border border-amber-700 bg-amber-950 px-3 py-1 text-xs font-semibold text-amber-300">
              در انتظار تأیید شما
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void onSaveDraft()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
          >
            <Save className="h-3.5 w-3.5" />
            ذخیره پیش‌نویس
          </button>
          <button
            type="button"
            onClick={() => void onApproveGate1()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
          >
            <ShieldCheck className="h-4 w-4" />
            تأیید و رفتن به استودیوی صدا
          </button>
        </div>
      </div>

      {/* AI Revision Box */}
      <form
        onSubmit={handleReviseSubmit}
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-800/60 bg-indigo-950/30 p-4"
      >
        <Sparkles className="h-4 w-4 shrink-0 text-indigo-400" />
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            aiMode === 'agy'
              ? 'border border-emerald-700/60 bg-emerald-950/70 text-emerald-300'
              : 'border border-indigo-700/60 bg-indigo-950/70 text-indigo-300'
          }`}
        >
          {aiMode === 'agy' ? 'اصلاح با ایجنت AGY' : 'اصلاح با Gemini API'}
        </span>
        <input
          type="text"
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="دستور اصلاحی به AI (مثلاً: هوک تندتر شود، سکانس ۲ عکس شود و تیتر کاور کوتاه‌تر شود)"
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={revising || !feedback.trim()}
          className={`rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${
            aiMode === 'agy'
              ? 'bg-emerald-600 hover:bg-emerald-500'
              : 'bg-indigo-600 hover:bg-indigo-500'
          }`}
        >
          {revising
            ? 'در حال اعمال اصلاح...'
            : aiMode === 'agy'
              ? 'اعمال اصلاح با AGY'
              : 'اعمال دستور اصلاحی'}
        </button>
      </form>

      {/* Title, Hook, Format */}
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 md:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-slate-400">عنوان قسمت</label>
          <input
            type="text"
            value={script.title}
            onChange={(e) => onChangeScript({ ...script, title: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">هوک ۳ ثانیه اول</label>
          <input
            type="text"
            value={script.hook}
            onChange={(e) => onChangeScript({ ...script, hook: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">فرمت ویدیو</label>
          <select
            value={formatId}
            onChange={(e) => onChangeFormat(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            <option value="ExplainerReel">ExplainerReel (توضیحی)</option>
            <option value="ListicleReel">ListicleReel (شماره‌دار لیستی)</option>
          </select>
        </div>
      </div>

      <SceneMixEditor key={episodeId + JSON.stringify(mix)} initial={mix} apply={next => onReviseWithAi('', next)} />
      <div className="space-y-4">
        {(() => {
          let totalSec = 0;
          let clipCount = 0;
          let clipSec = 0;
          for (const sc of script.scenes) {
            const linked = script.segments.filter((seg) => sc.segmentIds.includes(seg.id));
            const { sec } = estimateSceneDurationSec(sc, linked);
            totalSec += sec;
            if (sc.kind === 'clip') {
              clipCount += 1;
              clipSec += sec;
            }
          }
          return (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-bold text-slate-100">
                  کارت‌های سکانس و دکوپاژ ({script.scenes.length} سکانس)
                </h4>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-300">
                  کل تقریبی: ~{Math.round(totalSec)} ثانیه
                </span>
                {clipCount > 0 && (
                  <span
                    className="rounded-full border border-amber-500/40 bg-amber-950/40 px-2.5 py-0.5 text-[11px] text-amber-200"
                    title="مدت نهایی بر اساس خروجی صوتی نریشن تعیین می‌شود؛ این عدد تخمین تقریبی برای مدیریت کریدیت ویدیو است."
                  >
                    ویدیو AI: {clipCount} کلیپ (~{Math.round(clipSec)} ثانیه تخمینی)
                  </span>
                )}
              </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => {
                const segId = `s${String(script.segments.length + 1).padStart(2, '0')}`;
                const scId = `sc${String(script.scenes.length + 1).padStart(2, '0')}`;
                onChangeScript({
                  ...script,
                  segments: [...script.segments, { id: segId, text: 'متن نریشن جدید...' }],
                  scenes: [
                    ...script.scenes,
                    {
                      id: scId,
                      segmentIds: [segId],
                      kind: 'kinetic-text',
                      onScreenText: 'تیتر کوتاه',
                      decoupage: {
                        setting: 'پس‌زمینه گرافیکی برند',
                        camera: 'ثابت',
                        action: 'نمایش تایپوگرافی متحرک',
                      },
                    },
                  ],
                });
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-400 hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              افزودن سکانس جدید
            </button>
              </div>
            </div>
          );
        })()}

        {script.scenes.map((sc, scIdx) => {
          const linkedSegments = script.segments.filter((seg) => sc.segmentIds.includes(seg.id));
          const { sec: estSec } = estimateSceneDurationSec(sc, linkedSegments);
          return (
            <div
              key={sc.id}
              style={{ borderInlineStartColor: sc.kind === 'clip' ? '#7650ed' : sc.kind === 'still' ? '#16ab99' : '#efac42' }}
              className="space-y-3 rounded-2xl border border-s-4 border-slate-800 bg-slate-900 p-4 focus-within:shadow-lg"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span title={sc.id} className="text-sm font-bold text-slate-100">
                    سکانس {(scIdx + 1).toLocaleString('fa-IR')}
                  </span>
                  <select
                    aria-label="نوع سکانس" value={sc.kind}
                    onChange={(e) => {
                      const nextKind = e.target.value as SceneKind;
                      const next = [...script.scenes];
                      next[scIdx] = {
                        ...sc,
                        kind: nextKind,
                        shotKey:
                          nextKind === 'clip' || nextKind === 'still'
                            ? sc.shotKey || `shot-${String(scIdx + 1).padStart(2, '0')}`
                            : undefined,
                        onScreenText:
                          nextKind === 'kinetic-text' || nextKind === 'title-card'
                            ? sc.onScreenText || 'متن روی تصویر'
                            : undefined,
                        motion: nextKind === 'still' ? sc.motion || 'kenburns-in' : undefined,
                      };
                      onChangeScript({ ...script, scenes: next });
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100"
                  >
                    <option value="clip">ویدیو</option>
                    <option value="still">عکس</option>
                    <option value="kinetic-text">موشن تایپ</option>
                    <option value="title-card">کارت عنوان</option>
                  </select>

                  {sc.kind === 'clip' || sc.kind === 'still' ? (
                    <input
                      type="text"
                      dir="ltr"
                      aria-label="شناسه شات" value={sc.shotKey ?? ''}
                      onChange={(e) => {
                        const next = [...script.scenes];
                        next[scIdx] = { ...sc, shotKey: e.target.value };
                        onChangeScript({ ...script, scenes: next });
                      }}
                      placeholder="shot-01"
                      className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-100"
                    />
                  ) : (
                    <input
                      type="text"
                      value={sc.onScreenText ?? ''}
                      onChange={(e) => {
                        const next = [...script.scenes];
                        next[scIdx] = { ...sc, onScreenText: e.target.value };
                        onChangeScript({ ...script, scenes: next });
                      }}
                      placeholder="متن فارسی روی تصویر"
                      className="w-56 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100"
                    />
                  )}

                  {sc.kind === 'still' && (
                    <select
                      value={sc.motion ?? 'kenburns-in'}
                      onChange={(e) => {
                        const next = [...script.scenes];
                        next[scIdx] = { ...sc, motion: e.target.value as StillMotion };
                        onChangeScript({ ...script, scenes: next });
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100"
                    >
                      <option value="kenburns-in">kenburns-in (زوم به داخل)</option>
                      <option value="kenburns-out">kenburns-out (زوم به بیرون)</option>
                      <option value="pan">pan (حرکت افقی)</option>
                      <option value="none">none (ثابت)</option>
                    </select>
                  )}

                  <span
                    className={`rounded-lg border px-2 py-0.5 font-mono text-[11px] ${
                      sc.kind === 'clip'
                        ? 'border-amber-500/40 bg-amber-950/40 text-amber-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                    title="مدت تخمینی سکانس (تعیین نهایی بر اساس طول نریشن صوتی است)"
                  >
                    حدود {estSec.toLocaleString('fa-IR')} ثانیه
                  </span>
                </div>

                {script.scenes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!window.confirm('این سکانس و متن نریشن آن حذف شود؟')) return;
                      const removedIds = new Set(sc.segmentIds);
                      onChangeScript({
                        ...script,
                        segments: script.segments.filter((s) => !removedIds.has(s.id)),
                        scenes: script.scenes.filter((_, idx) => idx !== scIdx),
                      });
                    }}
                    aria-label="حذف سکانس و نریشن آن" className="rounded-lg p-2 text-rose-400 hover:bg-rose-950"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Linked Narration Segments */}
              <div className="space-y-2">
                <h5 className="text-xs font-semibold text-slate-400">نریشن</h5>
                {linkedSegments.map((seg) => {
                  const segIdx = script.segments.findIndex((x) => x.id === seg.id);
                  return (
                    <div key={seg.id} className="flex items-center gap-2">
                      <textarea
                        aria-label={'نریشن ' + seg.id}
                        rows={2}
                        value={seg.text}
                        onChange={(e) => {
                          const nextSegs = [...script.segments];
                          nextSegs[segIdx] = { ...seg, text: e.target.value };
                          onChangeScript({ ...script, segments: nextSegs });
                        }}
                        className="min-w-0 flex-1 resize-y rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-sm leading-7 text-slate-100 focus:border-indigo-500"
                      />
                    </div>
                  );
                })}
              </div>

              <details className="group border-t border-slate-800 pt-3">
                <summary className="flex cursor-pointer items-center gap-3 text-xs text-indigo-300">
                  <span className="shrink-0 font-semibold">ویرایش دکوپاژ</span>
                  <span className="min-w-0 flex-1 truncate text-slate-400">{sc.decoupage?.action || sc.decoupage?.setting}</span>
                  <ChevronDown size={16} className="shrink-0 group-open:rotate-180" />
                </summary>
              <div className="mt-3 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-800/80 bg-slate-950/70 p-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">لوکیشن و فضا</label>
                  <input
                    type="text"
                    value={sc.decoupage?.setting ?? ''}
                    onChange={(e) => {
                      const next = [...script.scenes];
                      next[scIdx] = {
                        ...sc,
                        decoupage: {
                          ...sc.decoupage,
                          setting: e.target.value,
                          camera: sc.decoupage?.camera ?? 'کلوزآپ ملایم',
                          action: sc.decoupage?.action ?? 'حرکت سوژه در کادر',
                        },
                      };
                      onChangeScript({ ...script, scenes: next });
                    }}
                    placeholder="اتاق کار گرم با نور میز..."
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">زاویه و حرکت دوربین</label>
                  <input
                    type="text"
                    value={sc.decoupage?.camera ?? ''}
                    onChange={(e) => {
                      const next = [...script.scenes];
                      next[scIdx] = {
                        ...sc,
                        decoupage: {
                          ...sc.decoupage,
                          setting: sc.decoupage?.setting ?? 'فضای داخلی',
                          camera: e.target.value,
                          action: sc.decoupage?.action ?? 'حرکت سوژه در کادر',
                        },
                      };
                      onChangeScript({ ...script, scenes: next });
                    }}
                    placeholder="نمای بسته با حرکت آهسته به جلو"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1 block text-[11px] text-slate-400">رخداد بصری (Action)</label>
                  <textarea
                    rows={3}
                    value={sc.decoupage?.action ?? ''}
                    onChange={(e) => {
                      const next = [...script.scenes];
                      next[scIdx] = {
                        ...sc,
                        decoupage: {
                          ...sc.decoupage,
                          setting: sc.decoupage?.setting ?? 'فضای داخلی',
                          camera: sc.decoupage?.camera ?? 'نمای متوسط',
                          action: e.target.value,
                        },
                      };
                      onChangeScript({ ...script, scenes: next });
                    }}
                    placeholder="توضیح حرکت و کنش صحنه"
                    className="w-full resize-y rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs leading-relaxed text-slate-100"
                  />
                </div>
                {(sc.kind === 'clip' || sc.kind === 'still') && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] text-emerald-300">
                        کاراکترهای این صحنه (خالی = بدون کاراکتر)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={(sc.decoupage?.characters ?? []).join(', ')}
                        onChange={(e) => {
                          const list = e.target.value
                            .split(/[،,]/)
                            .map((s) => s.trim())
                            .filter(Boolean);
                          const next = [...script.scenes];
                          next[scIdx] = {
                            ...sc,
                            decoupage: {
                              ...sc.decoupage,
                              setting: sc.decoupage?.setting ?? 'فضای داخلی',
                              camera: sc.decoupage?.camera ?? 'نمای متوسط',
                              action: sc.decoupage?.action ?? 'حرکت سوژه در کادر',
                              characters: list,
                            },
                          };
                          onChangeScript({ ...script, scenes: next });
                        }}
                        placeholder="مثلاً char_sara (برای صحنه بدون کاراکتر خالی بگذارید)"
                        className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-amber-300">
                        برچسب موشن روی تصویر (اختیاری، ۲-۴ کلمه)
                      </label>
                      <input
                        type="text"
                        value={sc.overlayBadge ?? ''}
                        onChange={(e) => {
                          const next = [...script.scenes];
                          next[scIdx] = {
                            ...sc,
                            overlayBadge: e.target.value.trim() ? e.target.value : undefined,
                          };
                          onChangeScript({ ...script, scenes: next });
                        }}
                        placeholder="مثلاً: تلهٔ مقایسه یا ۱۵ میلیون ← ۲ میلیون"
                        className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="mb-1 block text-[11px] text-indigo-300">
                        پرامپت انگلیسی Flow (بدون متن روی تصویر)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={sc.decoupage?.visualPrompt ?? ''}
                        onChange={(e) => {
                          const next = [...script.scenes];
                          next[scIdx] = {
                            ...sc,
                            decoupage: {
                              ...sc.decoupage,
                              setting: sc.decoupage?.setting ?? 'Scene setting',
                              camera: sc.decoupage?.camera ?? 'Medium shot',
                              action: sc.decoupage?.action ?? 'Subject action',
                              visualPrompt: e.target.value,
                            },
                          };
                          onChangeScript({ ...script, scenes: next });
                        }}
                        placeholder="English prompt for Flow (no text on screen)..."
                        className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                      />
                    </div>
                  </>
                )}
              </div>
              </details>
            </div>
          );
        })}
      </div>

      {/* Cover Suggestion Editor */}
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-indigo-400" />
            <h4 className="text-sm font-bold text-slate-100">پیشنهاد کاور (رندر پس از تأیید صدا)</h4>
          </div>
          <button
            type="button"
            onClick={() => onOpenCoverStudio(episodeId)}
            className="rounded-lg border border-indigo-500/40 bg-indigo-950/50 px-3 py-1 text-xs font-semibold text-indigo-200 hover:bg-indigo-900/60"
          >
            باز کردن در استودیوی کاور
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-slate-400">قالب کاور</label>
            <select
              value={coverProps.template}
              onChange={(e) =>
                onChangeCoverProps({
                  ...coverProps,
                  template: e.target.value as CoverTemplateId,
                })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            >
              <option value="paper-torn">paper-torn</option>
              <option value="dark-editorial">dark-editorial</option>
              <option value="magazine-frame">magazine-frame</option>
              <option value="bold-poster">bold-poster</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">کلمات رنگی تیتر (با ویرگول)</label>
            <input
              type="text"
              value={(coverProps.highlightWords ?? []).join('، ')}
              onChange={(e) =>
                onChangeCoverProps({
                  ...coverProps,
                  highlightWords: e.target.value
                    .split(/[،,]+/)
                    .map((x) => x.trim())
                    .filter(Boolean),
                })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">تیتر ۲خطی کاور</label>
            <textarea
              rows={2}
              value={coverProps.headline}
              onChange={(e) => onChangeCoverProps({ ...coverProps, headline: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">متن نشان</label>
              <input
                type="text"
                value={coverProps.badgeText ?? ''}
                onChange={(e) => onChangeCoverProps({ ...coverProps, badgeText: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">برچسب قسمت</label>
              <input
                type="text"
                value={coverProps.episodeLabel ?? ''}
                onChange={(e) => onChangeCoverProps({ ...coverProps, episodeLabel: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
              />
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs text-indigo-300">
              پرامپت انگلیسی تصویر خام کاور (بدون متن، بالای کادر خلوت)
            </label>
            <input
              type="text"
              dir="ltr"
              value={coverProps.rawImagePrompt ?? ''}
              onChange={(e) =>
                onChangeCoverProps({ ...coverProps, rawImagePrompt: e.target.value })
              }
              placeholder="English raw cover prompt, clean upper 42%, no text..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* CTA, Caption, Hashtags */}
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 md:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-slate-400">CTA پایانی</label>
          <input
            type="text"
            value={script.cta}
            onChange={(e) => onChangeScript({ ...script, cta: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">کپشن اینستاگرام</label>
          <textarea
            rows={2}
            value={script.caption}
            onChange={(e) => onChangeScript({ ...script, caption: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">هشتگ‌ها (با فاصله)</label>
          <textarea
            rows={2}
            value={hashtagsText}
            onChange={(e) => onChangeHashtagsText(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          />
        </div>
      </div>
    </fieldset>
  );
};
