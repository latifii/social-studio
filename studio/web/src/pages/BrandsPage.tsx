import { captionOptions, CaptionAdjustments } from '../components/episode/CaptionPicker';
import React, { useEffect, useState } from 'react';
import { Plus, Save, Trash2, Upload, History } from 'lucide-react';
import type { BrandProfile, CoverTemplateId, VideoFormatId } from '@studio/schema';
import {
  BrandDetailResponse,
  BrandListItem,
  buildMediaUrl,
  ensureMediaNonce,
  studioApi,
} from '../api/client';
import { MemoryPanel } from '../components/MemoryPanel';
import { CharactersPanel } from '../components/CharactersPanel';

function createEmptyBrandDraft(presets: Array<{ name: string; data: Record<string, unknown> }>): BrandProfile {
  const firstPreset = presets[0]?.data as Partial<BrandProfile> | undefined;
  return {
    slug: '',
    extends: presets[0] ? `preset:${presets[0].name}` : undefined,
    identity: {
      name: '',
      handle: '@',
      language: 'fa',
      niche: '',
    },
    contentRules: firstPreset?.contentRules ?? {
      targetDurationSec: 40,
      hookMaxSec: 3,
      cutIntervalSec: [2, 4],
      forbiddenMentions: [],
      ctaStyle: 'محترمانه و ارزشمند برای گیرنده',
      maxHashtags: 8,
    },
    tone: firstPreset?.tone ?? { style: 'محاوره‌ای، شفاف و پرانرژی' },
    formats: { allowed: ['ExplainerReel'], default: 'ExplainerReel' },
    cover: firstPreset?.cover ?? {
      template: 'paper-torn',
      displayFont: 'Lalezar',
      bodyFont: 'Vazirmatn',
      brandFooter: '',
      colors: {
        background: '#FAE7CE',
        ink: '#17171A',
        badgeBg: '#093B8D',
        badgeText: '#FAF5EC',
        accentPrimary: '#BE3723',
        accentSecondary: '#D6941E',
      },
      layout: { headlineTop: 108, headlineToBadgeGap: 18 },
    },
    video: firstPreset?.video ?? {
      captions: { style: 'word-highlight', position: 'lower-third', font: 'Vazirmatn' },
      motionPreset: 'tactile-soft',
      transitions: 'soft-cut',
      music: { style: 'ملایم و بی‌کلام', duckDb: -6 },
    },
    audio: firstPreset?.audio ?? {
      source: 'tts',
      ttsModel: 'gemini-3.8-flash-tts',
      voice: 'Bodi',
      tempo: 1.12,
      stylePrompt: '',
      pronunciation: {},
      loudnessLufs: -14,
    },
    media: {
      imageProvider: 'flow-mcp',
      videoProvider: 'flow-mcp',
      preferredVideoModel: 'default',
      preferredImageModel: 'default',
      videoResolution: '720p',
      maxCreditsPerScene: null,
      fallbackProvider: null,
      videoStylePrompt: firstPreset?.media?.videoStylePrompt ?? 'Cinematic miniature scene, no text',
      coverStylePrompt: firstPreset?.media?.coverStylePrompt ?? 'Minimal editorial backdrop, top 42% empty, no text',
      referenceAssetKeys: [],
    },
    examples: { approvedEpisodeSlugs: [] },
  };
}

export const BrandsPage: React.FC<{ startNew: boolean; onBrandsChange: (brands: BrandListItem[]) => void }> = ({ startNew, onBrandsChange }) => {
  const [brands, setBrands] = useState<BrandListItem[]>([]);
  const [presets, setPresets] = useState<Array<{ name: string; data: Record<string, unknown> }>>([]);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [detail, setDetail] = useState<BrandDetailResponse | null>(null);
  const [draft, setDraft] = useState<BrandProfile | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [mediaNonce, setMediaNonce] = useState<string | null>(null);

  const [newPronKey, setNewPronKey] = useState('');
  const [newPronVal, setNewPronVal] = useState('');
  const [forbiddenText, setForbiddenText] = useState('');

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function loadAll(selectSlug?: string) {
    const [bRes, pRes, nonce] = await Promise.all([
      studioApi.listBrands(),
      studioApi.getPresets(),
      ensureMediaNonce(),
    ]);
    setBrands(bRes.brands);
    onBrandsChange(bRes.brands);
    setPresets(pRes.presets);
    setMediaNonce(nonce);

    if (!selectSlug && startNew) { startNewBrand(pRes.presets); return; }
    const target = selectSlug ?? selectedSlug ?? bRes.brands[0]?.slug ?? null;
    if (target) {
      await loadDetail(target);
    }
  }

  async function loadDetail(slug: string) {
    setIsNew(false);
    setSelectedSlug(slug);
    const d = await studioApi.getBrand(slug);
    setDetail(d);
    setDraft(structuredClone(d.brand.profile));
    setForbiddenText(d.brand.profile.contentRules.forbiddenMentions.join('، '));
  }

  useEffect(() => {
    void loadAll().catch(() => setMessage({ type: 'err', text: 'دریافت اطلاعات برند ممکن نشد.' }));
  }, []);

  function startNewBrand(available = presets) {
    setIsNew(true);
    setSelectedSlug(null);
    setDetail(null);
    const fresh = createEmptyBrandDraft(available);
    setDraft(fresh);
    setForbiddenText(fresh.contentRules.forbiddenMentions.join('، '));
    setMessage(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    setMessage(null);
    try {
      const payload: BrandProfile = {
        ...draft,
        contentRules: {
          ...draft.contentRules,
          forbiddenMentions: forbiddenText
            .split(/[،,]/)
            .map((s) => s.trim())
            .filter(Boolean),
        },
        cover: {
          ...draft.cover,
          brandFooter: draft.cover.brandFooter.trim() || draft.identity.name,
        },
      };

      const saved = isNew
        ? await studioApi.createBrand(payload)
        : await studioApi.updateBrand(draft.slug, payload);

      setMessage({ type: 'ok', text: `برند «${saved.brand.name}» با موفقیت ذخیره شد.` });
      await loadAll(saved.brand.slug);
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadRef(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedSlug) return;
    try {
      await studioApi.uploadBrandReference(selectedSlug, file);
      await loadDetail(selectedSlug);
      setMessage({ type: 'ok', text: 'تصویر مرجع برند آپلود شد.' });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      e.target.value = '';
    }
  }

  async function handleDeleteRef(key: string) {
    if (!selectedSlug) return;
    const filename = key.split('/').pop() ?? '';
    await studioApi.deleteBrandReference(selectedSlug, filename);
    await loadDetail(selectedSlug);
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Brands Sidebar */}
      <aside className="lg:col-span-4 space-y-4">
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <h2 className="text-lg font-bold text-slate-100">برندها ({brands.length.toLocaleString('fa-IR')})</h2>
          <button
            type="button"
            onClick={() => startNewBrand()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            ساخت برند جدید
          </button>
        </div>

        <div className="space-y-2.5">
          {brands.map((b) => {
            const active = !isNew && selectedSlug === b.slug;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => void loadDetail(b.slug)}
                className={`w-full rounded-xl border p-3.5 text-right transition ${
                  active
                    ? 'border-indigo-500 bg-indigo-950/40'
                    : 'border-slate-800 bg-slate-900 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-100">{b.name}</div>
                    <div className="text-xs text-slate-400" dir="ltr">
                      {b.handle}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="h-5 w-5 rounded-full border border-white/20"
                      style={{ backgroundColor: b.profile.cover.colors.background }}
                    />
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                      نسخه {b.versionNumber.toLocaleString('fa-IR')}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Version History */}
        {detail && (
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold text-slate-300">
              <History className="h-4 w-4 text-indigo-400" />
              تاریخچهٔ نسخه‌های پروفایل
            </div>
            <ul className="space-y-1 text-xs text-slate-400">
              {detail.versions.map((v) => (
                <li key={v.id} className="flex justify-between">
                  <span>نسخه {v.versionNumber}</span>
                  <span>{new Date(v.createdAt).toLocaleDateString('fa-IR')}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>

      {/* Brand Form */}
      <section className="lg:col-span-8">
        {draft ? (
          <form
            onSubmit={handleSave}
            className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900 p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <h3 className="text-lg font-bold text-slate-100">
                {isNew ? 'برند جدید' : `ویرایش برند: ${draft.identity.name}`}
              </h3>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving ? 'در حال ذخیره...' : 'ذخیره نسخه جدید'}
              </button>
            </div>

            {message && (
              <div
                className={`rounded-lg px-4 py-2.5 text-sm ${
                  message.type === 'ok'
                    ? 'bg-emerald-950/70 text-emerald-200 border border-emerald-700'
                    : 'bg-rose-950/70 text-rose-200 border border-rose-700'
                }`}
              >
                {message.text}
              </div>
            )}

            {/* Identity */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="studio-slug" className="mb-1 block text-xs text-slate-400">شناسهٔ برند (انگلیسی)</label>
                <input
                  id="studio-slug"
                  type="text"
                  dir="ltr"
                  disabled={!isNew}
                  value={draft.slug}
                  onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                  placeholder="my-brand"
                  required
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">الگوی پایه</label>
                <select
                  value={draft.extends ?? ''}
                  onChange={(e) =>
                    setDraft({ ...draft, extends: e.target.value || undefined })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                >
                  <option value="">بدون preset</option>
                  {presets.map((p) => (
                    <option key={p.name} value={`preset:${p.name}`}>
                      preset:{p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="studio-identity-name" className="mb-1 block text-xs text-slate-400">نام فارسی برند</label>
                <input
                  id="studio-identity-name"
                  type="text"
                  value={draft.identity.name}
                  onChange={(e) =>
                    setDraft({ ...draft, identity: { ...draft.identity, name: e.target.value } })
                  }
                  required
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="studio-identity-handle" className="mb-1 block text-xs text-slate-400">شناسه اینستاگرام</label>
                <input
                  id="studio-identity-handle"
                  type="text"
                  dir="ltr"
                  value={draft.identity.handle}
                  onChange={(e) =>
                    setDraft({ ...draft, identity: { ...draft.identity, handle: e.target.value } })
                  }
                  required
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="studio-identity-niche" className="mb-1 block text-xs text-slate-400">حوزهٔ موضوعی</label>
                <input
                  id="studio-identity-niche"
                  type="text"
                  value={draft.identity.niche}
                  onChange={(e) =>
                    setDraft({ ...draft, identity: { ...draft.identity, niche: e.target.value } })
                  }
                  required
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
            </div>

            {/* Cover Template & Colors */}
            <div className="space-y-3 border-t border-slate-800 pt-4">
              <h4 className="text-sm font-bold text-slate-200">هویت بصری کاور</h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <div>
                  <label htmlFor="studio-cover-template" className="mb-1 block text-xs text-slate-400">قالب کاور</label>
                  <select
                    id="studio-cover-template"
                    value={draft.cover.template}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        cover: { ...draft.cover, template: e.target.value as CoverTemplateId },
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  >
                    <option value="paper-torn">paper-torn (کاغذی)</option>
                    <option value="dark-editorial">dark-editorial (تیره تحلیلی)</option>
                    <option value="magazine-frame">magazine-frame (مجله‌ای)</option>
                    <option value="bold-poster">bold-poster (پوستری)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="studio-formats-default" className="mb-1 block text-xs text-slate-400">فرمت پیش‌فرض ویدیو</label>
                  <select
                    id="studio-formats-default"
                    value={draft.formats.default}
                    onChange={(e) => {
                      const fmt = e.target.value as VideoFormatId;
                      setDraft({
                        ...draft,
                        formats: { allowed: ['ExplainerReel', 'ListicleReel'], default: fmt },
                      });
                    }}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  >
                    <option value="ExplainerReel">ExplainerReel</option>
                    <option value="ListicleReel">ListicleReel</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="studio-cover-displayFont" className="mb-1 block text-xs text-slate-400">فونت تیتر</label>
                  <select
                    id="studio-cover-displayFont"
                    value={draft.cover.displayFont}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        cover: { ...draft.cover, displayFont: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  >
                    <option value="Lalezar">Lalezar</option>
                    <option value="Rubik">Rubik</option>
                    <option value="Vazirmatn">Vazirmatn</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="studio-cover-brandFooter" className="mb-1 block text-xs text-slate-400">امضای پایین کاور</label>
                  <input
                    id="studio-cover-brandFooter"
                    type="text"
                    value={draft.cover.brandFooter}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        cover: { ...draft.cover, brandFooter: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="studio-video-captions-style" className="mb-1 block text-xs text-slate-400">سبک زیرنویس</label>
                  <select
                    id="studio-video-captions-style"
                    value={draft.video.captions.style}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        video: {
                          ...draft.video,
                          captions: {
                            ...draft.video.captions,
                            style: e.target.value as BrandProfile['video']['captions']['style'],
                          },
                        },
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  >
                    {captionOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </div>
              </div>
              <CaptionAdjustments value={draft.video.captions} onChange={patch =>
                setDraft({ ...draft, video: { ...draft.video, captions: { ...draft.video.captions, ...patch } } })} />

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {(
                  [
                    ['background', 'پس‌زمینه'],
                    ['ink', 'متن'],
                    ['badgeBg', 'پس‌زمینه نشان'],
                    ['badgeText', 'متن نشان'],
                    ['accentPrimary', 'تأکید اصلی'],
                    ['accentSecondary', 'تأکید فرعی'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block text-xs text-slate-400">
                    {label}
                    <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 p-1.5">
                      <input
                        type="color"
                        value={draft.cover.colors[key]}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            cover: {
                              ...draft.cover,
                              colors: { ...draft.cover.colors, [key]: e.target.value },
                            },
                          })
                        }
                        className="h-6 w-8 cursor-pointer rounded bg-transparent"
                      />
                      <span className="font-mono text-[11px] text-slate-300" dir="ltr">
                        {draft.cover.colors[key]}
                      </span>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* Content Rules & Audio */}
            <div className="space-y-3 border-t border-slate-800 pt-4">
              <h4 className="text-sm font-bold text-slate-200">قوانین محتوا، صدا و مدیا</h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div>
                  <label htmlFor="studio-contentRules-targetDurationSec" className="mb-1 block text-xs text-slate-400">مدت هدف (ثانیه)</label>
                  <input
                    id="studio-contentRules-targetDurationSec"
                    type="number"
                    value={draft.contentRules.targetDurationSec}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        contentRules: {
                          ...draft.contentRules,
                          targetDurationSec: Number(e.target.value) || 40,
                        },
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="studio-audio-voice" className="mb-1 block text-xs text-slate-400">گوینده TTS</label>
                  <input
                    id="studio-audio-voice"
                    type="text"
                    dir="ltr"
                    value={draft.audio.voice}
                    onChange={(e) =>
                      setDraft({ ...draft, audio: { ...draft.audio, voice: e.target.value } })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="studio-audio-tempo" className="mb-1 block text-xs text-slate-400">سرعت گفتار (Tempo)</label>
                  <input
                    id="studio-audio-tempo"
                    type="number"
                    step="0.02"
                    value={draft.audio.tempo}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        audio: { ...draft.audio, tempo: Number(e.target.value) || 1 },
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    سقف اختیاری کردیت هر شات
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={draft.media.maxCreditsPerScene ?? ''}
                    onChange={(e) => {
                      const v = e.target.value.trim();
                      setDraft({
                        ...draft,
                        media: {
                          ...draft.media,
                          maxCreditsPerScene: v === '' ? null : Number(v),
                        },
                      });
                    }}
                    placeholder="خالی = بدون سقف"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="studio-forbiddenText" className="mb-1 block text-xs text-slate-400">
                  عبارت‌های ممنوعه (با ویرگول جدا کنید)
                </label>
                <input
                  id="studio-forbiddenText"
                  type="text"
                  value={forbiddenText}
                  onChange={(e) => setForbiddenText(e.target.value)}
                  placeholder="نام کتاب، نام نویسنده"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="studio-media-videoStylePrompt" className="mb-1 block text-xs text-slate-400">
                    پرامپت سبک ویدیو (انگلیسی، بدون متن)
                  </label>
                  <textarea
                    id="studio-media-videoStylePrompt"
                    rows={2}
                    dir="ltr"
                    value={draft.media.videoStylePrompt}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        media: { ...draft.media, videoStylePrompt: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="studio-media-coverStylePrompt" className="mb-1 block text-xs text-slate-400">
                    پرامپت سبک کاور (انگلیسی، بدون متن)
                  </label>
                  <textarea
                    id="studio-media-coverStylePrompt"
                    rows={2}
                    dir="ltr"
                    value={draft.media.coverStylePrompt}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        media: { ...draft.media, coverStylePrompt: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Pronunciation Dictionary */}
            <div className="space-y-2 border-t border-slate-800 pt-4">
              <h4 className="text-sm font-bold text-slate-200">دیکشنری تلفظ برند (TTS)</h4>
              <div className="flex flex-wrap gap-2">
                {Object.entries(draft.audio.pronunciation).map(([k, v]) => (
                  <span
                    key={k}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1 text-xs"
                  >
                    <span dir="ltr" className="font-mono text-indigo-300">
                      {k}
                    </span>
                    <span>←</span>
                    <span className="text-emerald-300">{v}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const copy = { ...draft.audio.pronunciation };
                        delete copy[k];
                        setDraft({ ...draft, audio: { ...draft.audio, pronunciation: copy } });
                      }}
                      className="text-rose-400 hover:text-rose-300"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  dir="ltr"
                  value={newPronKey}
                  onChange={(e) => setNewPronKey(e.target.value)}
                  placeholder="کلمه انگلیسی (مثلاً Decoy)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                />
                <input
                  type="text"
                  value={newPronVal}
                  onChange={(e) => setNewPronVal(e.target.value)}
                  placeholder="تلفظ فارسی (مثلاً دیکوی)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newPronKey.trim() || !newPronVal.trim()) return;
                    setDraft({
                      ...draft,
                      audio: {
                        ...draft.audio,
                        pronunciation: {
                          ...draft.audio.pronunciation,
                          [newPronKey.trim()]: newPronVal.trim(),
                        },
                      },
                    });
                    setNewPronKey('');
                    setNewPronVal('');
                  }}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                >
                  افزودن تلفظ
                </button>
              </div>
            </div>

            {/* Brand Reference Assets */}
            {!isNew && selectedSlug && (
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-200">
                    تصاویر مرجع برند
                  </h4>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700">
                    <Upload className="h-3.5 w-3.5" />
                    آپلود تصویر مرجع
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleUploadRef}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(detail?.referenceFiles ?? []).map((key) => (
                    <div
                      key={key}
                      className="group relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950"
                    >
                      <img
                        src={buildMediaUrl(key, mediaNonce)}
                        alt={key}
                        className="h-32 w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => void handleDeleteRef(key)}
                        className="absolute left-1.5 top-1.5 rounded-md bg-rose-900/90 p-1 text-white opacity-90 hover:bg-rose-700"
                        title="حذف"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-8 text-center text-slate-400">
            {message?.text ?? 'برای شروع یک برند بسازید.'}
          </div>
        )}
        {selectedSlug && (
          <div className="mt-6">
            {!isNew && <MemoryPanel key={selectedSlug} slug={selectedSlug} />}
            <CharactersPanel brandSlug={selectedSlug} />
          </div>
        )}
      </section>
    </div>
  );
};
