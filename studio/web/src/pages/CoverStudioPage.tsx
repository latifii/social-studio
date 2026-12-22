import React, { useEffect, useState } from 'react';
import { Player } from '@remotion/player';
import { Eye, Layers, Save, Sparkles, Upload } from 'lucide-react';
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
  const [selectedEpisodeId, setSelectedEpisodeId] = useState(initialEpisodeId ?? '');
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

  useEffect(() => {
    void (async () => {
      const [bRes, nonce] = await Promise.all([studioApi.listBrands(), ensureMediaNonce()]);
      setBrands(bRes.brands);
      setMediaNonce(nonce);
      const firstSlug = bRes.brands[0]?.slug ?? '';
      if (firstSlug) setSelectedBrandSlug(firstSlug);
    })();
  }, []);

  useEffect(() => {
    if (!selectedBrandSlug) return;
    void (async () => {
      const epRes = await studioApi.listEpisodes(selectedBrandSlug);
      setEpisodes(epRes.episodes);
      const nextId =
        initialEpisodeId && epRes.episodes.some((e) => e.id === initialEpisodeId)
          ? initialEpisodeId
          : epRes.episodes[0]?.id ?? '';
      setSelectedEpisodeId(nextId);
    })();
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
    if (selectedEpisodeId) void refreshEpisode(selectedEpisodeId);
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

  async function handleUploadRawCover(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedEpisodeId) return;
    const res = await studioApi.uploadEpisodeAsset(selectedEpisodeId, {
      step: 'cover-raw',
      file,
    });
    setCoverDraft((prev) => ({ ...prev, rawImageKey: res.artifact.storageKey }));
    setStatusMsg('تصویر خام کاور آپلود شد.');
    e.target.value = '';
  }

  const brandProfile =
    detail?.brand.profile ?? brands.find((b) => b.slug === selectedBrandSlug)?.profile;

  const playerInputProps: DynamicCoverInputProps | null = brandProfile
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
      <div className="lg:col-span-6 space-y-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-lg font-bold text-white">استودیوی زندهٔ کاور</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSaveProps()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
            >
              <Save className="h-3.5 w-3.5" />
              ذخیره
            </button>
            <button
              type="button"
              onClick={() => void handleRenderCover()}
              disabled={renderPct !== null || !selectedEpisodeId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {renderPct !== null ? `در حال رندر (${renderPct}%)` : 'رندر PNG'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-slate-400">برند</label>
            <select
              value={selectedBrandSlug}
              onChange={(e) => setSelectedBrandSlug(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              {brands.map((b) => (
                <option key={b.id} value={b.slug}>
                  {b.name} ({b.handle})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">قسمت</label>
            <select
              value={selectedEpisodeId}
              onChange={(e) => setSelectedEpisodeId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              {episodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.title} ({ep.slug})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-slate-400">قالب کاور</label>
            <select
              value={coverDraft.template}
              onChange={(e) =>
                setCoverDraft({ ...coverDraft, template: e.target.value as CoverTemplateId })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="paper-torn">paper-torn</option>
              <option value="dark-editorial">dark-editorial</option>
              <option value="magazine-frame">magazine-frame</option>
              <option value="bold-poster">bold-poster</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">برچسب قسمت (در dark-editorial)</label>
            <input
              type="text"
              value={coverDraft.episodeLabel ?? ''}
              onChange={(e) => setCoverDraft({ ...coverDraft, episodeLabel: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-slate-400">تیتر کاور (۲ خط با Enter)</label>
          <textarea
            rows={2}
            value={coverDraft.headline}
            onChange={(e) => setCoverDraft({ ...coverDraft, headline: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-slate-400">کلمات رنگی (با ویرگول)</label>
            <input
              type="text"
              value={highlightText}
              onChange={(e) => setHighlightText(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">متن نشان (Badge)</label>
            <input
              type="text"
              value={coverDraft.badgeText ?? ''}
              onChange={(e) => setCoverDraft({ ...coverDraft, badgeText: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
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
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700">
            <Upload className="h-3.5 w-3.5" />
            آپلود تصویر خام کاور
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleUploadRawCover(e)}
              className="hidden"
            />
          </label>
        </div>

        {statusMsg && (
          <div className="rounded-lg border border-indigo-800 bg-indigo-950/60 px-3 py-2 text-xs text-indigo-200">
            {statusMsg}
          </div>
        )}

        {renderedCoverArt && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
            <div className="mb-2 flex items-center justify-between text-xs text-slate-300">
              <span>آخرین فایل رندرشده (`cover.png`)</span>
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
      <div className="lg:col-span-6 flex flex-col items-center space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-1 text-xs">
            <button
              type="button"
              onClick={() => setAspectMode('9:16')}
              className={`rounded-md px-3 py-1 font-medium ${
                aspectMode === '9:16' ? 'bg-indigo-600 text-white' : 'text-slate-400'
              }`}
            >
              9:16 (تب Reels)
            </button>
            <button
              type="button"
              onClick={() => setAspectMode('3:4')}
              className={`rounded-md px-3 py-1 font-medium ${
                aspectMode === '3:4' ? 'bg-indigo-600 text-white' : 'text-slate-400'
              }`}
            >
              3:4 (گرید پروفایل)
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
            راهنمای Safe Zone
          </button>
        </div>

        {playerInputProps ? (
          <div
            dir="ltr"
            className={`relative overflow-hidden rounded-2xl border border-slate-700 bg-black shadow-2xl transition-all ${
              aspectMode === '3:4' ? 'h-[432px] w-[324px]' : 'h-[576px] w-[324px]'
            }`}
          >
            <div
              style={
                aspectMode === '3:4'
                  ? {
                      position: 'absolute',
                      top: -72, // centers 1440px crop inside 1920px scaled 0.3x -> 240 * 0.3 = 72px
                      left: 0,
                      width: 324,
                      height: 576,
                    }
                  : { width: 324, height: 576 }
              }
            >
              <Player
                component={DynamicCover}
                inputProps={playerInputProps}
                durationInFrames={1}
                compositionWidth={1080}
                compositionHeight={1920}
                fps={30}
                style={{ width: 324, height: 576 }}
              />
            </div>
          </div>
        ) : (
          <div className="flex h-96 items-center justify-center text-sm text-slate-500">
            <Layers className="ml-2 h-4 w-4" />
            در حال بارگذاری پیش‌نمایش...
          </div>
        )}
      </div>
    </div>
  );
};
