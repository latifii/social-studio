import React, { useEffect, useState } from 'react';
import { Player } from '@remotion/player';
import { Eye, Layers, Loader2, Save, Sparkles, Upload, Wand2 } from 'lucide-react';
import type { CoverProps, CoverTemplateId, DynamicCoverInputProps } from '@studio/schema';
import { DynamicCover } from '@remotion-src/cover-system/DynamicCover';
import {
  BrandListItem,
  EpisodeDetailResponse,
  buildMediaUrl,
  ensureMediaNonce,
  studioApi,
} from '../api/client';

export const CoverStudioPage: React.FC<{
  initialEpisodeId?: string | null;
}> = ({ initialEpisodeId }) => {
  const [brands, setBrands] = useState<BrandListItem[]>([]);
  const [selectedBrandSlug, setSelectedBrandSlug] = useState('');
  const [episodes, setEpisodes] = useState<Array<{ id: string; title: string; slug: string }>>([]);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState('');
  const [detail, setDetail] = useState<EpisodeDetailResponse | null>(null);
  const [mediaNonce, setMediaNonce] = useState<string | null>(null);

  const [coverDraft, setCoverDraft] = useState<CoverProps>({
    template: 'paper-torn',
    headline: 'عنوان نمونه\nکاور ریلز',
    highlightWords: ['نمونه'],
    badgeText: 'خطای شناختی',
    episodeLabel: '',
    rawImageKey: '',
  });
  const [highlightText, setHighlightText] = useState('نمونه');
  const [aspectMode, setAspectMode] = useState<'9:16' | '3:4'>('9:16');
  const [showGuides, setShowGuides] = useState(false);
  const [renderPct, setRenderPct] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [redesignInstructions, setRedesignInstructions] = useState('');
  const [redesignText, setRedesignText] = useState(false);
  const [autoRenderAfterRedesign, setAutoRenderAfterRedesign] = useState(true);
  const [redesignBusy, setRedesignBusy] = useState(false);
  const [redesignJob, setRedesignJob] = useState<{
    episode: string;
    id: string;
    autoRender: boolean;
  } | null>(null);

  useEffect(() => {
    void (async () => {
      const [bRes, nonce] = await Promise.all([studioApi.listBrands(), ensureMediaNonce()]);
      setBrands(bRes.brands);
      setMediaNonce(nonce);
      const selected = initialEpisodeId ? await studioApi.getEpisode(initialEpisodeId) : null;
      setSelectedBrandSlug(selected?.brand.slug ?? bRes.brands[0]?.slug ?? '');
    })().catch(() => setStatusMsg('دریافت اطلاعات قسمت ممکن نشد.'));
  }, [initialEpisodeId]);

  useEffect(() => {
    if (!selectedBrandSlug) return;
    let current = true;
    studioApi.listEpisodes(selectedBrandSlug).then(({ episodes }) => {
      if (!current) return;
      setEpisodes(episodes);
      setSelectedEpisodeId(episodes.find(e => e.id === initialEpisodeId)?.id ?? episodes[0]?.id ?? '');
    }).catch(() => setStatusMsg('دریافت فهرست قسمت‌ها ممکن نشد.'));
    return () => { current = false; };
  }, [selectedBrandSlug, initialEpisodeId]);

  const currentEpisode = React.useRef('');
  const [renderJob, setRenderJob] = useState<{ episode: string; id: string } | null>(null);

  async function refreshEpisode(id: string) {
    if (!id) return;
    const d = await studioApi.getEpisode(id);
    if (currentEpisode.current !== id) return;
    setDetail(d);
    if (d.episode.coverProps) {
      setCoverDraft(d.episode.coverProps);
      setHighlightText((d.episode.coverProps.highlightWords ?? []).join('، '));
    } else {
      const fallbackImg = d.brand.profile.media.referenceAssetKeys[0] ?? '';
      setCoverDraft({
        template: d.brand.profile.cover.template,
        headline: d.episode.title,
        highlightWords: [],
        badgeText: d.brand.profile.identity.name,
        episodeLabel: `قسمت ${d.episode.episodeNumber}`,
        rawImageKey: fallbackImg,
      });
      setHighlightText('');
    }
  }

  useEffect(() => {
    currentEpisode.current = selectedEpisodeId;
    setStatusMsg(null);
    setRenderPct(null);
    setRenderJob(null);
    setRedesignJob(null);
    setRedesignBusy(false);
    setDetail(null);
    if (selectedEpisodeId) void refreshEpisode(selectedEpisodeId).catch(() => setStatusMsg('بارگذاری قسمت ممکن نشد.'));
    return () => { currentEpisode.current = ''; };
  }, [selectedEpisodeId]);

  async function handleSaveProps() {
    if (!selectedEpisodeId) return;
    const payload: CoverProps = {
      ...coverDraft,
      highlightWords: highlightText
        .split(/[،,]/)
        .map((s) => s.trim())
        .filter(Boolean),
    };
    await studioApi.saveCoverProps(selectedEpisodeId, payload);
    if (currentEpisode.current !== selectedEpisodeId) return;
    setStatusMsg('تنظیمات کاور ذخیره شد.');
    await refreshEpisode(selectedEpisodeId);
  }

  async function handleRenderCover() {
    if (!selectedEpisodeId) return;
    setRenderPct(0);
    try {
      await handleSaveProps();
      if (currentEpisode.current !== selectedEpisodeId) return;
      const { job } = await studioApi.enqueueJob(selectedEpisodeId, 'render_cover', true);
      if (currentEpisode.current !== selectedEpisodeId) return;
      setStatusMsg('رندر کاور در صف قرار گرفت...');
      setRenderJob({ episode: selectedEpisodeId, id: job.id });
    } catch (error) {
      if (currentEpisode.current !== selectedEpisodeId) return;
      setRenderPct(null);
      setStatusMsg(String(error));
    }
  }

  useEffect(() => {
    if (!renderJob || renderJob.episode !== selectedEpisodeId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const data = await studioApi.getEpisode(renderJob.episode);
        if (stopped) return;
        const job = data.jobs.find(j => j.id === renderJob.id);
        if (!job) throw new Error('رندر یافت نشد.');
        if (job.status === 'queued' || job.status === 'running') {
          setRenderPct(job.progressPct);
          timer = setTimeout(poll, 1000);
          return;
        }
        setDetail(data);
        setStatusMsg(job.status === 'done' ? 'کاور با موفقیت رندر شد!'
          : job.status === 'cancelled' ? 'رندر لغو شد.'
          : job.error || 'رندر نیاز به بررسی دارد.');
      } catch (error) {
        if (stopped) return;
        setStatusMsg(String(error));
      }
      setRenderPct(null);
      setRenderJob(null);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [renderJob, selectedEpisodeId]);

  useEffect(() => {
    if (!redesignJob || redesignJob.episode !== selectedEpisodeId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const data = await studioApi.getEpisode(redesignJob.episode);
        if (stopped) return;
        const job = data.jobs.find((j) => j.id === redesignJob.id);
        if (!job) throw new Error('کار ساخت تصویر کاور یافت نشد.');
        if (job.status === 'queued' || job.status === 'running') {
          setStatusMsg(`در حال ساخت تصویر جدید کاور در Flow (${job.progressPct}%)...`);
          timer = setTimeout(poll, 1500);
          return;
        }
        setDetail(data);
        if (data.episode.coverProps) {
          setCoverDraft(data.episode.coverProps);
          setHighlightText((data.episode.coverProps.highlightWords ?? []).join('، '));
        }
        if (job.status === 'done') {
          const autoRenderJob = redesignJob.autoRender
            ? data.jobs.find(
                (j) =>
                  j.type === 'render_cover' &&
                  (j.status === 'queued' || j.status === 'running')
              )
            : null;
          if (autoRenderJob) {
            setStatusMsg('تصویر جدید ساخته شد! در حال رندر PNG نهایی...');
            setRenderPct(autoRenderJob.progressPct);
            setRenderJob({ episode: redesignJob.episode, id: autoRenderJob.id });
          } else {
            setStatusMsg('تصویر جدید کاور با موفقیت ساخته شد!');
          }
        } else if (job.status === 'cancelled') {
          setStatusMsg('بازطراحی کاور لغو شد.');
        } else {
          setStatusMsg(job.error || 'ساخت تصویر کاور با خطا مواجه شد.');
        }
      } catch (error) {
        if (stopped) return;
        setStatusMsg(String(error));
      }
      setRedesignBusy(false);
      setRedesignJob(null);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [redesignJob, selectedEpisodeId]);

  async function handleRedesignCover() {
    if (!selectedEpisodeId) return;
    const instructions = redesignInstructions.trim();
    if (!instructions) {
      setStatusMsg('لطفاً ابتدا توضیحات مورد نظرتان را برای بازطراحی کاور بنویسید.');
      return;
    }
    setRedesignBusy(true);
    setStatusMsg('هوش مصنوعی در حال طراحی پرامپت جدید کاور است...');
    try {
      await handleSaveProps();
      if (currentEpisode.current !== selectedEpisodeId) return;
      const res = await studioApi.redesignCover(selectedEpisodeId, {
        instructions,
        redesignText,
        autoRender: autoRenderAfterRedesign,
      });
      if (currentEpisode.current !== selectedEpisodeId) return;
      setCoverDraft(res.cover);
      setHighlightText((res.cover.highlightWords ?? []).join('، '));
      if (res.mediaJobId && res.mode === 'direct-mcp') {
        setStatusMsg('پرامپت آماده شد! در حال ارسال به Google Flow برای ساخت تصویر جدید...');
        setRedesignJob({
          episode: selectedEpisodeId,
          id: res.mediaJobId,
          autoRender: res.autoRender,
        });
      } else {
        setRedesignBusy(false);
        setStatusMsg(
          'پرامپت و تنظیمات کاور بازطراحی شد. اتصال مستقیم Flow تنظیم نشده، بنابراین سفارش ساخت تصویر در صف قرار گرفت.'
        );
        await refreshEpisode(selectedEpisodeId);
      }
    } catch (error) {
      if (currentEpisode.current !== selectedEpisodeId) return;
      setRedesignBusy(false);
      setStatusMsg(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleUploadRawCover(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedEpisodeId) return;
    e.target.value = '';
    const res = await studioApi.uploadEpisodeAsset(selectedEpisodeId, {
      step: 'cover-raw',
      file,
    });
    if (currentEpisode.current !== selectedEpisodeId) return;
    setCoverDraft((prev) => ({ ...prev, rawImageKey: res.artifact.storageKey }));
    setStatusMsg('تصویر خام کاور آپلود شد.');
  }

  const brandProfile =
    detail?.brand.profile ?? brands.find((b) => b.slug === selectedBrandSlug)?.profile;

  const playerInputProps: DynamicCoverInputProps | null = brandProfile && detail
    ? {
        cover: {
          ...coverDraft,
          highlightWords: highlightText
            .split(/[،,]/)
            .map((s) => s.trim())
            .filter(Boolean),
          rawImageKey: buildMediaUrl(coverDraft.rawImageKey, mediaNonce) || 'assets/cover-art-ep01.jpg',
        },
        brandCover: brandProfile.cover,
        showGuides,
      }
    : null;

  const renderedCoverArt = detail?.artifacts.find((a) => a.step === 'cover');

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Controls */}
      <div className="lg:col-span-6 space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <div className="flex flex-wrap gap-3 items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-lg font-bold text-slate-100">طراحی کاور</h2>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!detail} onClick={() => void handleSaveProps().catch(err => setStatusMsg(String(err)))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
            >
              <Save className="h-3.5 w-3.5" />
              ذخیره
            </button>
            <button
              type="button"
              onClick={() => void handleRenderCover()}
              disabled={renderPct !== null || !detail}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {renderPct !== null ? `در حال رندر (${renderPct}%)` : 'رندر PNG'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="studio-selectedBrandSlug" className="mb-1 block text-xs text-slate-400">برند</label>
            <select
              id="studio-selectedBrandSlug"
              value={selectedBrandSlug}
              onChange={(e) => { setSelectedBrandSlug(e.target.value); setSelectedEpisodeId(''); setEpisodes([]); }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              {brands.map((b) => (
                <option key={b.id} value={b.slug}>
                  {b.name} ({b.handle})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="studio-selectedEpisodeId" className="mb-1 block text-xs text-slate-400">قسمت</label>
            <select
              id="studio-selectedEpisodeId"
              value={selectedEpisodeId}
              onChange={(e) => setSelectedEpisodeId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              {episodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="studio-template" className="mb-1 block text-xs text-slate-400">قالب کاور</label>
            <select
              id="studio-template"
              value={coverDraft.template}
              onChange={(e) =>
                setCoverDraft({ ...coverDraft, template: e.target.value as CoverTemplateId })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="paper-torn">کاغذی</option>
              <option value="dark-editorial">تحلیلی تیره</option>
              <option value="magazine-frame">مجله‌ای</option>
              <option value="bold-poster">پوستری</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">برچسب قسمت در قالب تیره</label>
            <input
              type="text"
              value={coverDraft.episodeLabel ?? ''}
              onChange={(e) => setCoverDraft({ ...coverDraft, episodeLabel: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
        </div>

        <div>
          <label htmlFor="studio-headline" className="mb-1 block text-xs text-slate-400">تیتر کاور (۲ خط با Enter)</label>
          <textarea
            id="studio-headline"
            rows={2}
            value={coverDraft.headline}
            onChange={(e) => setCoverDraft({ ...coverDraft, headline: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="studio-highlightText" className="mb-1 block text-xs text-slate-400">کلمات رنگی (با ویرگول)</label>
            <input
              id="studio-highlightText"
              type="text"
              value={highlightText}
              onChange={(e) => setHighlightText(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">متن نشان</label>
            <input
              type="text"
              value={coverDraft.badgeText ?? ''}
              onChange={(e) => setCoverDraft({ ...coverDraft, badgeText: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3">
          <div className="text-xs text-slate-400">
            <div>تصویر خام کاور:</div>
            <div className="font-mono text-slate-300" dir="ltr">
              {coverDraft.rawImageKey || 'تنظیم نشده'}
            </div>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-700">
            <Upload className="h-3.5 w-3.5" />
            آپلود تصویر خام کاور
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={!detail} onChange={(e) => void handleUploadRawCover(e).catch(err => setStatusMsg(String(err)))}
              className="sr-only"
            />
          </label>
        </div>

        {/* AI Cover Redesign Box */}
        <div className="space-y-3 rounded-xl border border-indigo-900/70 bg-indigo-950/20 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-sm font-bold text-indigo-200">
              <Wand2 className="h-4 w-4 text-indigo-400" />
              بازطراحی کاور با هوش مصنوعی
            </div>
            <span className="text-[11px] text-slate-400">AI + Google Flow</span>
          </div>
          <p className="text-xs text-slate-400">
            توضیح دهید کاور جدید چطور باشد (صحنه، حالت کاراکتر، استعاره بصری، نور یا حس‌وحال) تا هوش مصنوعی آن را از نو بسازد.
          </p>
          <textarea
            id="studio-cover-redesign-instructions"
            rows={3}
            value={redesignInstructions}
            onChange={(e) => setRedesignInstructions(e.target.value)}
            disabled={!detail || redesignBusy}
            placeholder="مثلاً: کاراکتر با تعجب به سه لیوان قهوه با اندازه‌های مختلف نگاه کند، فضای مینیمال‌تر و نور گرم‌تر باشد..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1.5 text-xs text-slate-300">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={redesignText}
                  onChange={(e) => setRedesignText(e.target.checked)}
                  disabled={redesignBusy}
                  className="rounded border-slate-600 bg-slate-900"
                />
                تیتر و متن نشان هم با هوش مصنوعی بازنویسی شوند
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={autoRenderAfterRedesign}
                  onChange={(e) => setAutoRenderAfterRedesign(e.target.checked)}
                  disabled={redesignBusy}
                  className="rounded border-slate-600 bg-slate-900"
                />
                پس از ساخت تصویر، رندر PNG هم خودکار انجام شود
              </label>
            </div>
            <button
              type="button"
              onClick={() => void handleRedesignCover()}
              disabled={!detail || redesignBusy || renderPct !== null || !redesignInstructions.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {redesignBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              {redesignBusy ? 'در حال بازطراحی...' : 'بازطراحی با هوش مصنوعی'}
            </button>
          </div>
          {coverDraft.rawImagePrompt && (
            <details className="text-[11px] text-slate-400">
              <summary className="cursor-pointer hover:text-slate-300">
                مشاهدهٔ پرامپت فعلی تصویر کاور
              </summary>
              <div
                dir="ltr"
                className="mt-1.5 rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-300"
              >
                {coverDraft.rawImagePrompt}
              </div>
            </details>
          )}
        </div>

        {statusMsg && (
          <div className="rounded-lg border border-indigo-800 bg-indigo-950/60 px-3 py-2 text-xs text-indigo-200">
            {statusMsg}
          </div>
        )}

        {renderedCoverArt && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
            <div className="mb-2 flex items-center justify-between text-xs text-slate-300">
              <span>آخرین کاور رندرشده</span>
              <a
                href={renderedCoverArt.url}
                target="_blank"
                rel="noreferrer"
                className="text-indigo-400 hover:underline"
              >
                باز کردن تصویر اصلی
              </a>
            </div>
            <img
              src={`${renderedCoverArt.url}?t=${encodeURIComponent(renderedCoverArt.id)}`}
              alt="Rendered cover"
              className="mx-auto h-48 rounded-lg border border-slate-800 object-contain"
            />
          </div>
        )}
      </div>

      {/* Live @remotion/player Preview */}
      <div className="cover-preview lg:col-span-6 flex flex-col items-center space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-1 text-xs">
            <button
              type="button"
              onClick={() => setAspectMode('9:16')}
              className={`rounded-md px-3 py-1 font-medium ${
                aspectMode === '9:16' ? 'bg-indigo-600 text-white' : 'text-slate-400'
              }`}
            >
              ریلز <bdi dir="ltr">9:16</bdi>
            </button>
            <button
              type="button"
              onClick={() => setAspectMode('3:4')}
              className={`rounded-md px-3 py-1 font-medium ${
                aspectMode === '3:4' ? 'bg-indigo-600 text-white' : 'text-slate-400'
              }`}
            >
              پروفایل <bdi dir="ltr">3:4</bdi>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowGuides((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs ${
              showGuides
                ? 'border-rose-500 bg-rose-950/60 text-rose-200'
                : 'border-slate-700 bg-slate-950 text-slate-300'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            نمایش حاشیهٔ امن
          </button>
        </div>

        {playerInputProps ? (
          <div
            dir="ltr"
            className="cover-frame"
            style={{ aspectRatio: aspectMode === '3:4' ? '3 / 4' : '9 / 16' }}
          >
            <div style={{ width: '100%', aspectRatio: '9 / 16' }}>
              <Player
                component={DynamicCover}
                inputProps={playerInputProps}
                durationInFrames={1}
                compositionWidth={1080}
                compositionHeight={1920}
                fps={30}
                style={{ width: '100%', height: '100%' }}
              />
            </div>
          </div>
        ) : (
          <div className="flex h-96 items-center justify-center text-sm text-slate-500">
            <Layers className="ml-2 h-4 w-4" />
            {!selectedEpisodeId ? 'برای پیش‌نمایش، یک قسمت انتخاب کنید.' : 'در حال بارگذاری پیش‌نمایش…'}
          </div>
        )}
      </div>
    </div>
  );
};
