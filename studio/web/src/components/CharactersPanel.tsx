import React, { useEffect, useState } from 'react';
import {
  Loader2,
  PencilLine,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  User,
  Users,
  Wand2,
} from 'lucide-react';
import {
  CharacterItem,
  buildMediaUrl,
  createCharacter,
  deleteCharacter,
  ensureMediaNonce,
  generateCharacterImage,
  listCharacters,
  suggestCharacters,
  uploadCharacterImage,
} from '../api/client';

interface CharactersPanelProps {
  brandSlug: string;
  episodeId?: string;
  refreshTrigger?: string | number;
}

export const CharactersPanel: React.FC<CharactersPanelProps> = ({
  brandSlug,
  episodeId,
  refreshTrigger = 0,
}) => {
  const [items, setItems] = useState<CharacterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mediaNonce, setMediaNonce] = useState<string | null>(null);
  const [imgBust, setImgBust] = useState<number>(Date.now());
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Two modes: AI vs Manual
  const [mode, setMode] = useState<'ai' | 'manual'>('ai');

  // AI mode states
  const [aiHint, setAiHint] = useState('');
  const [aiScope, setAiScope] = useState<'brand' | 'episode'>(episodeId ? 'episode' : 'brand');
  const [aiCount, setAiCount] = useState(2);
  const [aiBusy, setAiBusy] = useState(false);

  // Manual mode states
  const [name, setName] = useState('');
  const [flowAssetTitle, setFlowAssetTitle] = useState('');
  const [scope, setScope] = useState<'brand' | 'episode'>(episodeId ? 'episode' : 'brand');
  const [description, setDescription] = useState('');
  const [defaultOutfit, setDefaultOutfit] = useState('');
  const [manualFile, setManualFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // Per-character image action states
  const [busyCharId, setBusyCharId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, nonce] = await Promise.all([
        listCharacters(brandSlug, episodeId),
        ensureMediaNonce().catch(() => null),
      ]);
      setItems(res.characters);
      if (nonce) setMediaNonce(nonce);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت کاراکترها');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [brandSlug, episodeId, refreshTrigger]);

  const handleAiSuggest = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await suggestCharacters(brandSlug, {
        episodeId,
        scope: episodeId ? aiScope : 'brand',
        hint: aiHint.trim() || undefined,
        count: aiCount,
      });
      if (res.characters.length === 0) {
        setInfo('کاراکتر جدیدی پیشنهاد نشد (ممکن است مشابه کاراکترهای فعلی بوده باشد).');
      } else {
        setInfo(`${res.characters.length} کاراکتر پیشنهادی با AI ساخته شد. حالا می‌توانید برای هر کدام عکس بسازید یا آپلود کنید.`);
        setAiHint('');
        await load();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در پیشنهاد کاراکتر با AI');
    } finally {
      setAiBusy(false);
    }
  };

  const handleManualCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !flowAssetTitle.trim()) return;
    setSaving(true);
    setError(null);
    setInfo(null);
    try {
      const created = await createCharacter(brandSlug, {
        scope: episodeId ? scope : 'brand',
        source: 'manual',
        episodeId: episodeId && scope === 'episode' ? episodeId : null,
        name: name.trim(),
        flowAssetTitle: flowAssetTitle.trim(),
        description: description.trim(),
        defaultOutfit: defaultOutfit.trim(),
      });
      if (manualFile && created.character?.id) {
        await uploadCharacterImage(created.character.id, manualFile);
        setImgBust(Date.now());
      }
      setName('');
      setFlowAssetTitle('');
      setDescription('');
      setDefaultOutfit('');
      setManualFile(null);
      setInfo('کاراکتر جدید با موفقیت ثبت شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره کاراکتر');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadImage = async (charId: string, file: File) => {
    setBusyCharId(charId);
    setError(null);
    setInfo(null);
    try {
      await uploadCharacterImage(charId, file);
      setImgBust(Date.now());
      setInfo('عکس مرجع کاراکتر آپلود شد و در تولید کلیپ‌ها استفاده می‌شود.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در آپلود عکس کاراکتر');
    } finally {
      setBusyCharId(null);
    }
  };

  const handleGenerateImage = async (charId: string) => {
    setBusyCharId(charId);
    setError(null);
    setInfo(null);
    try {
      await generateCharacterImage(charId);
      setImgBust(Date.now());
      setInfo('عکس کاراکتر با هوش مصنوعی ساخته و ذخیره شد.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ساخت عکس کاراکتر با AI');
    } finally {
      setBusyCharId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await deleteCharacter(id);
      setItems((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف کاراکتر');
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-5" dir="rtl">
      {/* Header + Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-300">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-100">
              کاراکترهای ثابت {episodeId ? '(برند + همین قسمت)' : '(همه قسمت‌های برند)'}
            </h3>
            <p className="text-xs text-slate-400">
              عکس کاراکتر (تولید با AI یا آپلود دستی) به‌صورت خودکار به عنوان مرجع برای حفظ چهره در تمام کلیپ‌ها ارسال می‌شود.
            </p>
          </div>
        </div>

        {/* AI vs Manual Mode Toggle */}
        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
          <button
            type="button"
            onClick={() => setMode('ai')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === 'ai'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            ساخت با AI
          </button>
          <button
            type="button"
            onClick={() => setMode('manual')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === 'manual'
                ? 'bg-slate-800 text-slate-100 shadow'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <PencilLine className="h-3.5 w-3.5" />
            تعریف دستی
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/60 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}
      {info && (
        <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/60 px-3.5 py-2.5 text-xs text-emerald-200">
          {info}
        </div>
      )}

      {/* AI Mode Form */}
      {mode === 'ai' ? (
        <form
          onSubmit={handleAiSuggest}
          className="space-y-3 rounded-xl border border-indigo-500/20 bg-slate-950/70 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-indigo-300">
              پیشنهاد هوشمند کاراکتر {episodeId ? 'بر اساس سناریو و بریف این قسمت' : 'بر اساس هویت برند'}
            </span>
            {episodeId && (
              <span className="text-[11px] text-slate-500">
                هنگام ساخت سناریو هم کاراکترهای پیشنهادی به صورت خودکار اینجا اضافه می‌شوند
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <input
              type="text"
              placeholder="توضیح دلخواه (اختیاری — مثلاً یک راوی جوان با استایل مینیمال و عینک)"
              value={aiHint}
              onChange={(e) => setAiHint(e.target.value)}
              className="md:col-span-6 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            {episodeId && (
              <select
                value={aiScope}
                onChange={(e) => setAiScope(e.target.value as 'brand' | 'episode')}
                className="md:col-span-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value="episode">فقط همین قسمت</option>
                <option value="brand">همه قسمت‌های برند</option>
              </select>
            )}
            <select
              value={aiCount}
              onChange={(e) => setAiCount(Number(e.target.value))}
              className={`${episodeId ? 'md:col-span-1' : 'md:col-span-2'} rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none`}
            >
              <option value={1}>۱ نفر</option>
              <option value={2}>۲ نفر</option>
              <option value={3}>۳ نفر</option>
            </select>
            <button
              type="submit"
              disabled={aiBusy}
              className={`${episodeId ? 'md:col-span-3' : 'md:col-span-4'} inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-60`}
            >
              {aiBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  در حال طراحی...
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4" />
                  پیشنهاد کاراکتر با AI
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        /* Manual Mode Form */
        <form
          onSubmit={handleManualCreate}
          className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4"
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">نام کاراکتر *</label>
              <input
                type="text"
                placeholder="مثلاً سارا یا راوی"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">شناسه انگلیسی (Flow ID) *</label>
              <input
                type="text"
                placeholder="char_sara"
                value={flowAssetTitle}
                onChange={(e) => setFlowAssetTitle(e.target.value)}
                required
                dir="ltr"
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            {episodeId ? (
              <div>
                <label className="mb-1 block text-xs text-slate-400">محدوده استفاده</label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as 'brand' | 'episode')}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="episode">فقط همین قسمت</option>
                  <option value="brand">همه قسمت‌های برند</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs text-slate-400">محدوده استفاده</label>
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs text-indigo-300">
                  ثابت در همه قسمت‌های برند
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">توضیح ظاهری (ترجیحاً انگلیسی برای دقت بیشتر)</label>
              <input
                type="text"
                placeholder="Young Iranian woman, 28, dark wavy hair, warm studio light..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">لباس پیش‌فرض (اختیاری)</label>
              <input
                type="text"
                placeholder="Minimalist charcoal blazer over cream t-shirt"
                value={defaultOutfit}
                onChange={(e) => setDefaultOutfit(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300 hover:border-slate-500 hover:text-slate-100">
              <Upload className="h-3.5 w-3.5" />
              <span>{manualFile ? `عکس انتخاب‌شده: ${manualFile.name}` : 'آپلود عکس کاراکتر (اختیاری)'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => setManualFile(e.target.files?.[0] ?? null)}
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {saving ? 'در حال ذخیره...' : 'افزودن کاراکتر'}
            </button>
          </div>
        </form>
      )}

      {/* Characters Grid */}
      {loading ? (
        <div className="flex items-center gap-2 py-6 text-xs text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          در حال بارگذاری کاراکترها...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 py-8 text-center text-xs text-slate-400">
          هنوز کاراکتری ثبت نشده است. از دکمه «پیشنهاد کاراکتر با AI» یا «تعریف دستی» استفاده کنید.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {items.map((c) => {
            const isBusy = busyCharId === c.id;
            const imgUrl = c.referenceImageKey
              ? `${buildMediaUrl(c.referenceImageKey, mediaNonce)}?t=${imgBust}`
              : null;

            return (
              <div
                key={c.id}
                className="flex gap-4 rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5 transition hover:border-slate-700"
              >
                {/* Character Portrait Thumbnail */}
                <div className="relative h-28 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={c.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-600">
                      <User className="h-8 w-8" />
                      <span className="text-[10px]">بدون عکس</span>
                    </div>
                  )}
                  {isBusy && (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75">
                      <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
                    </div>
                  )}
                </div>

                {/* Character Info + Actions */}
                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="truncate text-sm font-bold text-slate-100">{c.name}</h4>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          c.scope === 'brand'
                            ? 'border border-indigo-700/60 bg-indigo-950/80 text-indigo-300'
                            : 'border border-amber-700/60 bg-amber-950/80 text-amber-300'
                        }`}
                      >
                        {c.scope === 'brand' ? 'همه قسمت‌ها' : 'فقط همین قسمت'}
                      </span>
                      {c.source === 'ai' && (
                        <span className="rounded-full border border-purple-700/60 bg-purple-950/80 px-2 py-0.5 text-[10px] font-semibold text-purple-300">
                          AI
                        </span>
                      )}
                    </div>

                    <div className="mt-0.5 text-[11px] font-mono text-indigo-400/90" dir="ltr">
                      asset:{c.flowAssetTitle}
                    </div>

                    {c.description && (
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-400">
                        {c.description}
                      </p>
                    )}
                    {c.defaultOutfit && (
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        لباس: {c.defaultOutfit}
                      </p>
                    )}
                  </div>

                  {/* Image & Delete Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleGenerateImage(c.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-600/50 bg-indigo-600/15 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 transition hover:bg-indigo-600/30 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      {c.referenceImageKey ? 'تولید مجدد عکس' : 'ساخت عکس با AI'}
                    </button>

                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-slate-500 hover:text-slate-100">
                      <Upload className="h-3 w-3" />
                      آپلود عکس
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={isBusy}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUploadImage(c.id, file);
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(c.id)}
                      className="mr-auto inline-flex items-center gap-1 rounded-lg border border-rose-900/60 bg-rose-950/30 px-2 py-1 text-[11px] text-rose-300 transition hover:bg-rose-900/50"
                      title="حذف کاراکتر"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
