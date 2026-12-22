import React, { useState } from 'react';
import { FileText, Image as ImageIcon, Sparkles, Trash2, Upload, Wand2 } from 'lucide-react';
import type { AiProviderMode, EpisodeBrief, VisualMix, VisualMixPreset } from '@studio/schema';
import { buildMediaUrl, studioApi } from '../../api/client';

const VISUAL_MIX_PRESETS: Array<{
  id: VisualMixPreset;
  label: string;
  mix: Omit<VisualMix, 'preset'>;
}> = [
  { id: 'video-only', label: 'فقط ویدیو', mix: { videoCount: 4, imageCount: 0, motionCount: 0 } },
  {
    id: 'video-image-motion',
    label: 'ویدیو + عکس + موشن',
    mix: { videoCount: 2, imageCount: 2, motionCount: 2 },
  },
  { id: 'image-motion', label: 'عکس + موشن', mix: { videoCount: 0, imageCount: 4, motionCount: 2 } },
  { id: 'video-motion', label: 'ویدیو + موشن', mix: { videoCount: 3, imageCount: 0, motionCount: 2 } },
  { id: 'image-only', label: 'فقط عکس', mix: { videoCount: 0, imageCount: 5, motionCount: 0 } },
];

export const WizardStep1Brief: React.FC<{
  episodeId: string;
  brief: EpisodeBrief;
  mediaNonce: string | null;
  aiMode?: AiProviderMode;
  busy: boolean;
  onChangeBrief: (next: EpisodeBrief) => void;
  onSaveAndGenerate: () => void;
  onError: (msg: string) => void;
  onInfo: (msg: string) => void;
}> = ({
  episodeId,
  brief,
  mediaNonce,
  aiMode = 'api',
  busy,
  onChangeBrief,
  onSaveAndGenerate,
  onError,
  onInfo,
}) => {
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [uploading, setUploading] = useState(false);

  async function handleFileUpload(file: File) {
    setUploading(true);
    try {
      const res = await studioApi.uploadBriefSource(episodeId, file);
      if (res.kind === 'image') {
        if (brief.sourceImageKeys.length >= 6) {
          onError('حداکثر ۶ تصویر مرجع مجاز است.');
          return;
        }
        onChangeBrief({
          ...brief,
          sourceImageKeys: [...brief.sourceImageKeys, res.storageKey],
        });
        onInfo('تصویر مرجع به منابع Brief اضافه شد.');
      } else {
        if (brief.sourceTexts.length >= 5) {
          onError('حداکثر ۵ متن منبع مجاز است.');
          return;
        }
        onChangeBrief({
          ...brief,
          sourceTexts: [...brief.sourceTexts, { title: res.title, content: res.content }],
        });
        onInfo(`متن منبع «${res.title}» اضافه شد.`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  }

  function handleAddNote() {
    if (!noteContent.trim()) return;
    if (brief.sourceTexts.length >= 5) {
      onError('حداکثر ۵ متن منبع مجاز است.');
      return;
    }
    onChangeBrief({
      ...brief,
      sourceTexts: [
        ...brief.sourceTexts,
        { title: noteTitle.trim() || `یادداشت ${brief.sourceTexts.length + 1}`, content: noteContent.trim() },
      ],
    });
    setNoteTitle('');
    setNoteContent('');
  }

  function updateMixCounts(patch: Partial<VisualMix>) {
    onChangeBrief({
      ...brief,
      visualMix: {
        ...brief.visualMix,
        preset: 'custom',
        ...patch,
      },
    });
  }

  return (
    <div className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
      {/* Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-lg font-bold text-white">قدم ۱ — ایده، منابع و ترکیب بصری</h3>
          <p className="text-xs text-slate-400">
            حالت شروع را انتخاب کنید، منابع متنی/تصویری بدهید و ترکیب صحنه‌ها را تنظیم کنید.
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-1">
          <button
            type="button"
            onClick={() => onChangeBrief({ ...brief, mode: 'ai-brief' })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              brief.mode === 'ai-brief'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            پیشنهاد سناریو با هوش مصنوعی
          </button>
          <button
            type="button"
            onClick={() => onChangeBrief({ ...brief, mode: 'manual-script' })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              brief.mode === 'manual-script'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            سناریو و نریشن خودم را دارم
          </button>
        </div>
      </div>

      {/* Topic & Instructions */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-300">
            عنوان / موضوع قسمت
          </label>
          <input
            type="text"
            value={brief.topic}
            onChange={(e) => onChangeBrief({ ...brief, topic: e.target.value })}
            placeholder="مثلاً: چرا مغز در خریدهای آنلاین فریب می‌خورد؟"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-300">
            توضیحات تکمیلی و زاویه دید (اختیاری)
          </label>
          <input
            type="text"
            value={brief.instructions ?? ''}
            onChange={(e) => onChangeBrief({ ...brief, instructions: e.target.value })}
            placeholder="مثلاً: با یک مثال ملموس از قیمت‌گذاری کافه شروع شود"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      {brief.mode === 'manual-script' && (
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-amber-300">
            متن نریشن خودتان (هوش مصنوعی بدون تغییر واژگان شما، روی آن دکوپاژ و کاور می‌سازد)
          </label>
          <textarea
            rows={5}
            value={brief.manualNarration ?? ''}
            onChange={(e) => onChangeBrief({ ...brief, manualNarration: e.target.value })}
            placeholder="متن کامل نریشن فارسی خود را اینجا بنویسید یا پیست کنید..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>
      )}

      {/* Sources (Text & Images ONLY — NO Video) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-200">منابع متنی (حداکثر ۵ مورد)</span>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700">
              <Upload className="h-3.5 w-3.5" />
              آپلود .txt / .md
              <input
                type="file"
                accept=".txt,.md,text/plain,text/markdown"
                disabled={uploading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileUpload(f);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>

          <div className="space-y-2">
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="عنوان یادداشت یا مقاله"
              className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white"
            />
            <textarea
              rows={3}
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder="متن خلاصه مقاله، آمار یا یادداشت خام..."
              className="w-full rounded-lg border border-slate-800 bg-slate-900 p-2.5 text-xs text-white"
            />
            <button
              type="button"
              onClick={handleAddNote}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              + افزودن یادداشت به منابع
            </button>
          </div>

          {brief.sourceTexts.length > 0 && (
            <div className="space-y-1.5 pt-2">
              {brief.sourceTexts.map((st, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs"
                >
                  <span className="truncate text-slate-200">
                    <strong>{st.title}</strong> ({st.content.length} کاراکتر)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeBrief({
                        ...brief,
                        sourceTexts: brief.sourceTexts.filter((_, i) => i !== idx),
                      })
                    }
                    className="text-rose-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-slate-200">
                تصاویر مرجع (حداکثر ۶ تصویر — بدون آپلود ویدیو)
              </span>
              <p className="text-[11px] text-slate-500">فقط PNG، JPG یا WEBP</p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700">
              <ImageIcon className="h-3.5 w-3.5" />
              {uploading ? 'در حال آپلود...' : 'آپلود عکس'}
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                disabled={uploading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileUpload(f);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>

          {brief.sourceImageKeys.length > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {brief.sourceImageKeys.map((key, idx) => (
                <div
                  key={key}
                  className="relative overflow-hidden rounded-lg border border-slate-800 bg-slate-900"
                >
                  <img
                    src={buildMediaUrl(key, mediaNonce)}
                    alt={`مرجع ${idx + 1}`}
                    className="h-24 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onChangeBrief({
                        ...brief,
                        sourceImageKeys: brief.sourceImageKeys.filter((k) => k !== key),
                      })
                    }
                    className="absolute top-1 left-1 rounded bg-slate-950/80 p-1 text-rose-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex h-32 items-center justify-center rounded-lg border border-dashed border-slate-800 text-xs text-slate-500">
              تصویر مرجعی اضافه نشده است (اختیاری)
            </div>
          )}
        </div>
      </div>

      {/* Visual Mix Configurator */}
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-white">تنظیم‌کنندهٔ ترکیب بصری (`VisualMix`)</span>
          <span className="text-xs text-slate-400">
            جمع کل صحنه‌ها:{' '}
            <strong className="text-indigo-300">
              {brief.visualMix.videoCount + brief.visualMix.imageCount + brief.visualMix.motionCount}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {VISUAL_MIX_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                onChangeBrief({
                  ...brief,
                  visualMix: { preset: p.id, ...p.mix },
                })
              }
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                brief.visualMix.preset === p.id
                  ? 'border-indigo-500 bg-indigo-600/30 text-indigo-100'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              onChangeBrief({
                ...brief,
                visualMix: { ...brief.visualMix, preset: 'custom' },
              })
            }
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              brief.visualMix.preset === 'custom'
                ? 'border-indigo-500 bg-indigo-600/30 text-indigo-100'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            سفارشی
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-slate-400">تعداد ویدیو (`clip`)</label>
            <input
              type="number"
              min={0}
              max={20}
              value={brief.visualMix.videoCount}
              onChange={(e) =>
                updateMixCounts({ videoCount: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">تعداد عکس (`still`)</label>
            <input
              type="number"
              min={0}
              max={20}
              value={brief.visualMix.imageCount}
              onChange={(e) =>
                updateMixCounts({ imageCount: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">
              تعداد موشن‌گرافیک (`kinetic-text` / `title-card`)
            </label>
            <input
              type="number"
              min={0}
              max={20}
              value={brief.visualMix.motionCount}
              onChange={(e) =>
                updateMixCounts({ motionCount: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            />
          </div>
        </div>
      </div>

      {/* Primary Generate CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-slate-400">
          موتور فعال:{' '}
          <strong className={aiMode === 'agy' ? 'text-emerald-300' : 'text-indigo-300'}>
            {aiMode === 'agy' ? 'ایجنت AGY (Antigravity CLI)' : 'Gemini API'}
          </strong>
        </span>
        <button
          type="button"
          onClick={onSaveAndGenerate}
          disabled={busy || !brief.topic.trim()}
          className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white shadow-lg disabled:opacity-50 ${
            aiMode === 'agy'
              ? 'bg-emerald-600 shadow-emerald-900/30 hover:bg-emerald-500'
              : 'bg-indigo-600 shadow-indigo-900/30 hover:bg-indigo-500'
          }`}
        >
          <Wand2 className="h-4 w-4" />
          {busy
            ? aiMode === 'agy'
              ? 'در حال تولید با ایجنت AGY...'
              : 'در حال تولید سناریو و دکوپاژ با Gemini...'
            : aiMode === 'agy'
              ? 'تولید سناریو و دکوپاژ با ایجنت AGY'
              : 'تولید سناریو و دکوپاژ با Gemini API'}
        </button>
      </div>
    </div>
  );
};
