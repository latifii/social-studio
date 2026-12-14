import React, { useState } from 'react';
import {
  CheckCircle2,
  Image as ImageIcon,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CoverProps, CoverTemplateId, SceneKind, Script, StillMotion } from '@studio/schema';

export const WizardStep2Review: React.FC<{
  episodeId: string;
  script: Script;
  hashtagsText: string;
  coverProps: CoverProps;
  formatId: string;
  scriptApproved: boolean;
  revising: boolean;
  onChangeScript: (next: Script) => void;
  onChangeHashtagsText: (next: string) => void;
  onChangeCoverProps: (next: CoverProps) => void;
  onChangeFormat: (nextFormat: string) => void;
  onSaveDraft: () => Promise<boolean>;
  onReviseWithAi: (feedback: string) => Promise<void>;
  onApproveGate1: () => Promise<void>;
  onOpenCoverStudio: (episodeId: string) => void;
}> = ({
  episodeId,
  script,
  hashtagsText,
  coverProps,
  formatId,
  scriptApproved,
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

  async function handleReviseSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!feedback.trim()) return;
    await onReviseWithAi(feedback.trim());
    setFeedback('');
  }

  return (
    <div className="space-y-6">
      {/* Header & Gate 1 Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-3">
          <div>
            <h3 className="text-lg font-bold text-white">
              قدم ۲ — بازبینی سناریو، دکوپاژ و کاور (دروازه ۱)
            </h3>
            <p className="text-xs text-slate-400">
              متن نریشن، دکوپاژ سکانس‌ها و مشخصات کاور را مستقیم ویرایش کنید یا به AI دستور اصلاح بدهید.
            </p>
          </div>
          {scriptApproved ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700 bg-emerald-950 px-3 py-1 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              دروازه ۱ تأیید شد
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
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700"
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
            تأیید سناریو و رفتن به استودیوی صدا (دروازه ۱)
          </button>
        </div>
      </div>

      {/* AI Revision Box */}
      <form
        onSubmit={handleReviseSubmit}
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-800/60 bg-indigo-950/30 p-4"
      >
        <Sparkles className="h-4 w-4 shrink-0 text-indigo-400" />
        <input
          type="text"
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="دستور اصلاحی به AI (مثلاً: هوک تندتر شود، سکانس ۲ عکس شود و تیتر کاور کوتاه‌تر شود)"
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={revising || !feedback.trim()}
          className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {revising ? 'در حال اعمال اصلاح...' : 'اعمال دستور اصلاحی'}
        </button>
      </form>

      {/* Title, Hook, Format */}
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 md:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-slate-400">عنوان قسمت</label>
          <input
            type="text"
            value={script.title}
            onChange={(e) => onChangeScript({ ...script, title: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">هوک ۳ ثانیه اول</label>
          <input
            type="text"
            value={script.hook}
            onChange={(e) => onChangeScript({ ...script, hook: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">فرمت ویدیو</label>
          <select
            value={formatId}
            onChange={(e) => onChangeFormat(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          >
            <option value="ExplainerReel">ExplainerReel (توضیحی)</option>
            <option value="ListicleReel">ListicleReel (شماره‌دار لیستی)</option>
          </select>
        </div>
      </div>

      {/* Scene Cards with Narration + Full Decoupage */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-white">
            کارت‌های سکانس و دکوپاژ ({script.scenes.length} سکانس)
          </h4>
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

        {script.scenes.map((sc, scIdx) => {
          const linkedSegments = script.segments.filter((seg) => sc.segmentIds.includes(seg.id));
          return (
            <div
              key={sc.id}
              className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-slate-800 px-2.5 py-1 font-mono text-xs font-bold text-indigo-300">
                    {sc.id}
                  </span>
                  <select
                    value={sc.kind}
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
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white"
                  >
                    <option value="clip">clip (ویدیو AI)</option>
                    <option value="still">still (عکس AI)</option>
                    <option value="kinetic-text">kinetic-text (موشن تایپ)</option>
                    <option value="title-card">title-card (تایتل کارت)</option>
                  </select>

                  {sc.kind === 'clip' || sc.kind === 'still' ? (
                    <input
                      type="text"
                      dir="ltr"
                      value={sc.shotKey ?? ''}
                      onChange={(e) => {
                        const next = [...script.scenes];
                        next[scIdx] = { ...sc, shotKey: e.target.value };
                        onChangeScript({ ...script, scenes: next });
                      }}
                      placeholder="shot-01"
                      className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-white"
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
                      className="w-56 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white"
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
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white"
                    >
                      <option value="kenburns-in">kenburns-in</option>
                      <option value="kenburns-out">kenburns-out</option>
                      <option value="pan">pan</option>
                      <option value="none">none</option>
                    </select>
                  )}
                </div>

                {script.scenes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const removedIds = new Set(sc.segmentIds);
                      onChangeScript({
                        ...script,
                        segments: script.segments.filter((s) => !removedIds.has(s.id)),
                        scenes: script.scenes.filter((_, idx) => idx !== scIdx),
                      });
                    }}
                    className="text-xs text-rose-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Linked Narration Segments */}
              <div className="space-y-2">
                {linkedSegments.map((seg) => {
                  const segIdx = script.segments.findIndex((x) => x.id === seg.id);
                  return (
                    <div key={seg.id} className="flex items-center gap-2">
                      <span className="w-10 font-mono text-xs text-slate-400" dir="ltr">
                        {seg.id}
                      </span>
                      <input
                        type="text"
                        value={seg.text}
                        onChange={(e) => {
                          const nextSegs = [...script.segments];
                          nextSegs[segIdx] = { ...seg, text: e.target.value };
                          onChangeScript({ ...script, segments: nextSegs });
                        }}
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Full Decoupage Editor */}
              <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-800/80 bg-slate-950/70 p-3 md:grid-cols-3">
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
                          setting: e.target.value,
                          camera: sc.decoupage?.camera ?? 'کلوزآپ ملایم',
                          action: sc.decoupage?.action ?? 'حرکت سوژه در کادر',
                          overlayNote: sc.decoupage?.overlayNote,
                          visualPrompt: sc.decoupage?.visualPrompt,
                          targetDurationSec: sc.decoupage?.targetDurationSec,
                        },
                      };
                      onChangeScript({ ...script, scenes: next });
                    }}
                    placeholder="اتاق کار گرم با نور میز..."
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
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
                          setting: sc.decoupage?.setting ?? 'فضای داخلی',
                          camera: e.target.value,
                          action: sc.decoupage?.action ?? 'حرکت سوژه در کادر',
                          overlayNote: sc.decoupage?.overlayNote,
                          visualPrompt: sc.decoupage?.visualPrompt,
                          targetDurationSec: sc.decoupage?.targetDurationSec,
                        },
                      };
                      onChangeScript({ ...script, scenes: next });
                    }}
                    placeholder="نمای بسته با حرکت آهسته به جلو"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">رخداد بصری (Action)</label>
                  <input
                    type="text"
                    value={sc.decoupage?.action ?? ''}
                    onChange={(e) => {
                      const next = [...script.scenes];
                      next[scIdx] = {
                        ...sc,
                        decoupage: {
                          setting: sc.decoupage?.setting ?? 'فضای داخلی',
                          camera: sc.decoupage?.camera ?? 'نمای متوسط',
                          action: e.target.value,
                          overlayNote: sc.decoupage?.overlayNote,
                          visualPrompt: sc.decoupage?.visualPrompt,
                          targetDurationSec: sc.decoupage?.targetDurationSec,
                        },
                      };
                      onChangeScript({ ...script, scenes: next });
                    }}
                    placeholder="توضیح حرکت و کنش صحنه"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                {(sc.kind === 'clip' || sc.kind === 'still') && (
                  <div className="md:col-span-3">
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
                            setting: sc.decoupage?.setting ?? 'Scene setting',
                            camera: sc.decoupage?.camera ?? 'Medium shot',
                            action: sc.decoupage?.action ?? 'Subject action',
                            overlayNote: sc.decoupage?.overlayNote,
                            visualPrompt: e.target.value,
                            targetDurationSec: sc.decoupage?.targetDurationSec,
                          },
                        };
                        onChangeScript({ ...script, scenes: next });
                      }}
                      placeholder="English prompt for Flow (no text on screen)..."
                      className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-white"
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Cover Suggestion Editor */}
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-indigo-400" />
            <h4 className="text-sm font-bold text-white">پیشنهاد کاور (رندر خودکار پس از دروازه ۲)</h4>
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
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">تیتر ۲خطی کاور</label>
            <textarea
              rows={2}
              value={coverProps.headline}
              onChange={(e) => onChangeCoverProps({ ...coverProps, headline: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">متن نشان (`badgeText`)</label>
              <input
                type="text"
                value={coverProps.badgeText ?? ''}
                onChange={(e) => onChangeCoverProps({ ...coverProps, badgeText: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">برچسب قسمت</label>
              <input
                type="text"
                value={coverProps.episodeLabel ?? ''}
                onChange={(e) => onChangeCoverProps({ ...coverProps, episodeLabel: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>
        </div>
      </div>

      {/* CTA, Caption, Hashtags */}
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 md:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-slate-400">CTA پایانی</label>
          <input
            type="text"
            value={script.cta}
            onChange={(e) => onChangeScript({ ...script, cta: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">کپشن اینستاگرام</label>
          <textarea
            rows={2}
            value={script.caption}
            onChange={(e) => onChangeScript({ ...script, caption: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">هشتگ‌ها (با فاصله)</label>
          <textarea
            rows={2}
            value={hashtagsText}
            onChange={(e) => onChangeHashtagsText(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
        </div>
      </div>
    </div>
  );
};
