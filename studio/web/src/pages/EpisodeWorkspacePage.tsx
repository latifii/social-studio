import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import { CharactersPanel } from '../components/CharactersPanel';
import type {
  CaptionWord,
  CoverProps,
  EpisodeAudioConfig,
  EpisodeBrief,
  Script,
} from '@studio/schema';
import {
  AiProviderStatus,
  BrandListItem,
  EpisodeDetailResponse,
  FlowStatus,
  PackageBuildResponse,
  QaReportResponse,
  StudioSseEvent,
  ensureMediaNonce,
  studioApi,
} from '../api/client';
import { WizardStep1Brief } from '../components/episode/WizardStep1Brief';
import { WizardStep2Review } from '../components/episode/WizardStep2Review';
import { WizardStep3Voice } from '../components/episode/WizardStep3Voice';
import { WizardStep4Pipeline } from '../components/episode/WizardStep4Pipeline';

type WizardStepId = 1 | 2 | 3 | 4;

const WIZARD_STEPS: Array<{ id: WizardStepId; title: string; subtitle: string }> = [
  { id: 1, title: '۱. ایده و ترکیب بصری', subtitle: 'Brief و منابع' },
  { id: 2, title: '۲. سناریو، دکوپاژ و کاور', subtitle: 'دروازه ۱ (تأیید)' },
  { id: 3, title: '۳. استودیوی صدا', subtitle: 'دروازه ۲ (تأیید)' },
  { id: 4, title: '۴. ساخت خودکار و تحویل', subtitle: 'Flow، رندر و ZIP' },
];

function createEmptyBrief(title: string): EpisodeBrief {
  return {
    mode: 'ai-brief',
    topic: title,
    instructions: '',
    manualNarration: '',
    sourceTexts: [],
    sourceImageKeys: [],
    visualMix: {
      preset: 'video-image-motion',
      videoCount: 2,
      imageCount: 2,
      motionCount: 2,
    },
  };
}

function createEmptyScript(title: string): Script {
  return {
    title,
    hook: 'جملهٔ هوک ۳ ثانیه اول...',
    segments: [
      { id: 's01', text: 'جملهٔ اول نریشن...', emphasis: [] },
      { id: 's02', text: 'جملهٔ دوم نریشن...', emphasis: [] },
    ],
    scenes: [
      {
        id: 'sc01',
        segmentIds: ['s01'],
        kind: 'kinetic-text',
        onScreenText: 'تیتر اول',
        decoupage: {
          setting: 'پس‌زمینه گرافیکی برند',
          camera: 'ثابت',
          action: 'نمایش تیتر اول',
        },
      },
      {
        id: 'sc02',
        segmentIds: ['s02'],
        kind: 'title-card',
        onScreenText: 'جمع‌بندی',
        decoupage: {
          setting: 'پس‌زمینه گرافیکی برند',
          camera: 'ثابت',
          action: 'جمع‌بندی پایانی',
        },
      },
    ],
    cta: 'این پست را برای دوستت بفرست.',
    caption: 'توضیح کوتاه کپشن پست...',
    hashtags: ['#ریلز'],
  };
}

function createDefaultCoverProps(brand: BrandListItem | undefined, title: string): CoverProps {
  return {
    template: brand?.profile.cover.template ?? 'paper-torn',
    headline: title,
    highlightWords: [],
    badgeText: '',
    episodeLabel: '',
    rawImageKey: '',
    rawImagePrompt: brand?.profile.media.coverStylePrompt ?? '',
  };
}

function detectInitialStep(d: EpisodeDetailResponse): WizardStepId {
  if (d.episode.audioApproved || d.episode.pipelineState.active || d.episode.pipelineState.stage !== 'idle') {
    return 4;
  }
  if (d.episode.scriptApproved) {
    return 3;
  }
  if (d.episode.script) {
    return 2;
  }
  return 1;
}

export const EpisodeWorkspacePage: React.FC<{
  lastEvent: StudioSseEvent | null;
  flowStatus?: FlowStatus | null;
  aiStatus?: AiProviderStatus | null;
  onOpenCoverStudio: (episodeId: string) => void;
}> = ({ lastEvent, flowStatus = null, aiStatus = null, onOpenCoverStudio }) => {
  const [brands, setBrands] = useState<BrandListItem[]>([]);
  const [brandSlug, setBrandSlug] = useState('');
  const [episodes, setEpisodes] = useState<
    Array<{ id: string; title: string; slug: string; episodeNumber: number; scriptApproved: boolean }>
  >([]);
  const [selectedEpId, setSelectedEpId] = useState('');
  const [detail, setDetail] = useState<EpisodeDetailResponse | null>(null);
  const [mediaNonce, setMediaNonce] = useState<string | null>(null);

  const [activeStep, setActiveStep] = useState<WizardStepId>(1);
  const [newEpTitle, setNewEpTitle] = useState('');

  const [briefDraft, setBriefDraft] = useState<EpisodeBrief>(createEmptyBrief('قسمت جدید'));
  const [scriptDraft, setScriptDraft] = useState<Script>(createEmptyScript('قسمت جدید'));
  const [hashtagsText, setHashtagsText] = useState('#ریلز');
  const [coverDraft, setCoverDraft] = useState<CoverProps>(createDefaultCoverProps(undefined, 'قسمت جدید'));
  const [audioConfigDraft, setAudioConfigDraft] = useState<EpisodeAudioConfig>({ source: 'tts' });
  const [captionsDraft, setCaptionsDraft] = useState<CaptionWord[]>([]);
  const [normalizedPreview, setNormalizedPreview] = useState<string | null>(null);

  const [generatingScript, setGeneratingScript] = useState(false);
  const [revisingScript, setRevisingScript] = useState(false);
  const [busyTts, setBusyTts] = useState(false);
  const [busyApprove2, setBusyApprove2] = useState(false);

  const [showSafeZone, setShowSafeZone] = useState(false);
  const [qaReport, setQaReport] = useState<QaReportResponse | null>(null);
  const [qaBusy, setQaBusy] = useState(false);
  const [pkgResult, setPkgResult] = useState<PackageBuildResponse | null>(null);
  const [pkgBusy, setPkgBusy] = useState(false);

  const [publishedAtInput, setPublishedAtInput] = useState('');
  const [postUrlInput, setPostUrlInput] = useState('');
  const [viewsInput, setViewsInput] = useState('');
  const [likesInput, setLikesInput] = useState('');
  const [commentsInput, setCommentsInput] = useState('');
  const [sharesInput, setSharesInput] = useState('');
  const [savesInput, setSavesInput] = useState('');
  const [metricsNotes, setMetricsNotes] = useState('');

  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    void ensureMediaNonce().then(setMediaNonce).catch(() => undefined);
    void (async () => {
      const res = await studioApi.listBrands();
      setBrands(res.brands);
      if (res.brands[0]) setBrandSlug(res.brands[0].slug);
    })();
  }, []);

  async function refreshList(slug: string, selectId?: string) {
    if (!slug) return;
    const res = await studioApi.listEpisodes(slug);
    setEpisodes(res.episodes);
    const target =
      selectId ??
      (res.episodes.some((e) => e.id === selectedEpId) ? selectedEpId : res.episodes[0]?.id ?? '');
    setSelectedEpId(target);
  }

  useEffect(() => {
    if (brandSlug) void refreshList(brandSlug);
  }, [brandSlug]);

  async function refreshDetail(epId: string, resetWizardStep = false) {
    if (!epId) {
      setDetail(null);
      return;
    }
    const d = await studioApi.getEpisode(epId);
    setDetail(d);
    setBriefDraft(d.episode.brief ?? createEmptyBrief(d.episode.title));

    if (d.episode.script) {
      setScriptDraft(d.episode.script);
      setHashtagsText(d.episode.script.hashtags.join(' '));
    } else {
      const fresh = createEmptyScript(d.episode.title);
      setScriptDraft(fresh);
      setHashtagsText(fresh.hashtags.join(' '));
    }

    setCoverDraft(d.episode.coverProps ?? createDefaultCoverProps(d.brand, d.episode.title));
    setAudioConfigDraft(
      d.episode.audioConfig ?? {
        source: d.brand.profile.audio.source,
        voice: d.brand.profile.audio.voice,
        tempo: d.brand.profile.audio.tempo,
        stylePrompt: d.brand.profile.audio.stylePrompt,
      }
    );
    setCaptionsDraft(d.captions);
    setPublishedAtInput(d.episode.publishedAt ? d.episode.publishedAt.slice(0, 16) : '');
    setPostUrlInput(d.episode.postUrl ?? '');
    setViewsInput(d.episode.manualMetrics?.views !== undefined ? String(d.episode.manualMetrics.views) : '');
    setLikesInput(d.episode.manualMetrics?.likes !== undefined ? String(d.episode.manualMetrics.likes) : '');
    setCommentsInput(d.episode.manualMetrics?.comments !== undefined ? String(d.episode.manualMetrics.comments) : '');
    setSharesInput(d.episode.manualMetrics?.shares !== undefined ? String(d.episode.manualMetrics.shares) : '');
    setSavesInput(d.episode.manualMetrics?.saves !== undefined ? String(d.episode.manualMetrics.saves) : '');
    setMetricsNotes(d.episode.manualMetrics?.notes ?? '');

    if (resetWizardStep) {
      setQaReport(null);
      setPkgResult(null);
      setNormalizedPreview(null);
      setActiveStep(detectInitialStep(d));
    }
  }

  useEffect(() => {
    void refreshDetail(selectedEpId, true);
  }, [selectedEpId]);

  useEffect(() => {
    if (!lastEvent || !selectedEpId) return;
    if (lastEvent.type === 'episode:updated' && lastEvent.episodeId === selectedEpId) {
      void refreshDetail(selectedEpId, false);
    } else if (lastEvent.type === 'job:updated') {
      const job = lastEvent.job as { episodeId?: string } | undefined;
      if (job?.episodeId === selectedEpId) {
        void refreshDetail(selectedEpId, false);
      }
    }
  }, [lastEvent, selectedEpId]);

  async function handleCreateEpisode(e: React.FormEvent) {
    e.preventDefault();
    if (!brandSlug || !newEpTitle.trim()) return;
    setMsg(null);
    try {
      const res = await studioApi.createEpisode({ brandSlug, title: newEpTitle.trim() });
      setNewEpTitle('');
      await refreshList(brandSlug, res.episode.id);
      setActiveStep(1);
      setMsg({ type: 'ok', text: `قسمت جدید (${res.episode.slug}) ساخته شد.` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  }

  function parseHashtags(): string[] {
    return hashtagsText
      .split(/[\s،,]+/)
      .map((t) => t.trim())
      .filter(Boolean);
  }

  async function handleGenerateFromBrief() {
    if (!selectedEpId) return;
    setGeneratingScript(true);
    setMsg(null);
    try {
      await studioApi.saveBrief(selectedEpId, briefDraft);
      const gen = await studioApi.generateScript(selectedEpId, briefDraft);
      await refreshDetail(selectedEpId, false);
      setActiveStep(2);
      setMsg({
        type: 'ok',
        text: `سناریو، دکوپاژ و پیشنهاد کاور ساخته شد (تخمین مدت: ${gen.estimatedDurationSec} ثانیه).`,
      });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setGeneratingScript(false);
    }
  }

  async function handleSaveDraft(narrationOnly = false): Promise<boolean> {
    if (!selectedEpId) return false;
    setMsg(null);
    try {
      const payload: Script = { ...scriptDraft, hashtags: parseHashtags() };
      const res = await studioApi.saveScript(selectedEpId, payload, narrationOnly);
      if (coverDraft.headline.trim()) {
        await studioApi.saveCoverProps(selectedEpId, coverDraft);
      }
      await refreshDetail(selectedEpId, false);
      setMsg({
        type: 'ok',
        text: `تغییرات ذخیره شد (تخمین مدت: ${res.estimatedDurationSec} ثانیه)${
          res.warnings.length ? ` — هشدار: ${res.warnings.join(' | ')}` : ''
        }`,
      });
      return true;
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
      return false;
    }
  }

  async function handleReviseWithAi(feedback: string) {
    if (!selectedEpId) return;
    setRevisingScript(true);
    setMsg(null);
    try {
      const savedOk = await handleSaveDraft(false);
      if (!savedOk) return;
      const rev = await studioApi.reviseScript(selectedEpId, feedback);
      await refreshDetail(selectedEpId, false);
      setMsg({
        type: 'ok',
        text: `دستور اصلاحی اعمال شد (تخمین مدت: ${rev.estimatedDurationSec} ثانیه).`,
      });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setRevisingScript(false);
    }
  }

  async function handleApproveGate1() {
    if (!selectedEpId) return;
    setMsg(null);
    try {
      const savedOk = await handleSaveDraft(false);
      if (!savedOk) return;
      await studioApi.approveEpisode(selectedEpId);
      await refreshDetail(selectedEpId, false);
      setActiveStep(3);
      setMsg({ type: 'ok', text: 'دروازه ۱ تأیید شد. به استودیوی صدا خوش آمدید!' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  }

  async function handleGenerateTts() {
    if (!selectedEpId) return;
    setBusyTts(true);
    setMsg(null);
    try {
      await studioApi.saveAudioConfig(selectedEpId, audioConfigDraft);
      const payload: Script = { ...scriptDraft, hashtags: parseHashtags() };
      await studioApi.saveScript(selectedEpId, payload, true);
      await studioApi.enqueueJob(selectedEpId, 'tts', true);
      await refreshDetail(selectedEpId, false);
      setMsg({ type: 'ok', text: 'تولید صدا در صف قرار گرفت؛ پس از اتمام می‌توانید گوش دهید.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyTts(false);
    }
  }

  async function handleUploadHumanAudio(file: File) {
    if (!selectedEpId) return;
    setMsg(null);
    try {
      await studioApi.saveAudioConfig(selectedEpId, { ...audioConfigDraft, source: 'human' });
      await studioApi.uploadEpisodeAsset(selectedEpId, { step: 'audio', file });
      await refreshDetail(selectedEpId, false);
      setMsg({ type: 'ok', text: 'ضبط انسانی با استاندارد -14 LUFS نرمال‌سازی و ذخیره شد.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  }

  async function handleApproveGate2(review = false) {
    if (!selectedEpId) return;
    setBusyApprove2(true);
    setMsg(null);
    try {
      await studioApi.approveAudio(selectedEpId, true, review);
      await refreshDetail(selectedEpId, false);
      setActiveStep(4);
      setMsg({ type: 'ok', text: review ? 'بعد از ساخت رسانه‌ها، استوری‌بورد آمادهٔ بازبینی می‌شود.' : 'ساخت خودکار شروع شد.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyApprove2(false);
    }
  }

  async function handleSavePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEpId) return;
    setMsg(null);
    try {
      const toOptInt = (s: string) => (s.trim() === '' ? undefined : Number(s));
      await studioApi.savePublishInfo(selectedEpId, {
        publishedAt: publishedAtInput ? new Date(publishedAtInput).toISOString() : null,
        postUrl: postUrlInput.trim() || null,
        manualMetrics: {
          views: toOptInt(viewsInput),
          likes: toOptInt(likesInput),
          comments: toOptInt(commentsInput),
          shares: toOptInt(sharesInput),
          saves: toOptInt(savesInput),
          notes: metricsNotes.trim() || undefined,
        },
      });
      await refreshDetail(selectedEpId, false);
      setMsg({ type: 'ok', text: 'اطلاعات انتشار و آمار دستی ذخیره شد.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  }

  const audioArtifact = detail?.artifacts.find((a) => a.step === 'audio');

  return (
    <div className="space-y-6">
      {/* Top Bar: Brand + Episode Selector + Create */}
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs text-slate-400">برند</label>
            <select
              value={brandSlug}
              onChange={(e) => setBrandSlug(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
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
              value={selectedEpId}
              onChange={(e) => setSelectedEpId(e.target.value)}
              className="min-w-56 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              {episodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  #{ep.episodeNumber} · {ep.title} ({ep.slug})
                </option>
              ))}
            </select>
          </div>
        </div>

        <form onSubmit={handleCreateEpisode} className="flex items-end gap-2">
          <div>
            <label className="mb-1 block text-xs text-slate-400">عنوان قسمت جدید</label>
            <input
              type="text"
              value={newEpTitle}
              onChange={(e) => setNewEpTitle(e.target.value)}
              placeholder="مثلاً اثر لنگر"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            ساخت قسمت
          </button>
        </form>
      </div>

      {msg && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-sm ${
            msg.type === 'ok'
              ? 'border-emerald-700 bg-emerald-950/70 text-emerald-200'
              : 'border-rose-700 bg-rose-950/70 text-rose-200'
          }`}
        >
          {msg.text}
        </div>
      )}

      {detail && (
        <>
          {/* 4-Step Guided Wizard Stepper */}
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
            {WIZARD_STEPS.map((st) => {
              const isCurrent = activeStep === st.id;
              const isCompleted =
                (st.id === 1 && Boolean(detail.episode.script)) ||
                (st.id === 2 && detail.episode.scriptApproved) ||
                (st.id === 3 && detail.episode.audioApproved) ||
                (st.id === 4 && detail.episode.pipelineState.stage === 'done');
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setActiveStep(st.id)}
                  className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-right transition ${
                    isCurrent
                      ? 'border-indigo-500 bg-indigo-950/70 text-white shadow-lg shadow-indigo-950/40'
                      : isCompleted
                        ? 'border-emerald-800/70 bg-emerald-950/20 text-emerald-200 hover:bg-emerald-950/40'
                        : 'border-slate-800 bg-slate-900/50 text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold">{st.title}</div>
                    <div className="text-[11px] opacity-75">{st.subtitle}</div>
                  </div>
                  {isCompleted && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
                </button>
              );
            })}
          </div>

          {activeStep === 1 && (
            <WizardStep1Brief
              episodeId={detail.episode.id}
              brief={briefDraft}
              mediaNonce={mediaNonce}
              aiMode={aiStatus?.mode ?? 'api'}
              busy={generatingScript}
              onChangeBrief={setBriefDraft}
              onSaveAndGenerate={() => void handleGenerateFromBrief()}
              onError={(text) => setMsg({ type: 'err', text })}
              onInfo={(text) => setMsg({ type: 'ok', text })}
            />
          )}

          {activeStep === 2 && (
            <WizardStep2Review
              episodeId={detail.episode.id}
              script={scriptDraft}
              hashtagsText={hashtagsText}
              coverProps={coverDraft}
              formatId={detail.episode.formatId}
              scriptApproved={detail.episode.scriptApproved}
              aiMode={aiStatus?.mode ?? 'api'}
              revising={revisingScript}
              onChangeScript={setScriptDraft}
              onChangeHashtagsText={setHashtagsText}
              onChangeCoverProps={setCoverDraft}
              onChangeFormat={(nextFormat) => {
                void studioApi
                  .saveMeta(detail.episode.id, { formatId: nextFormat })
                  .then(() => refreshDetail(detail.episode.id, false));
              }}
              onSaveDraft={() => handleSaveDraft(false)}
              onReviseWithAi={handleReviseWithAi}
              onApproveGate1={handleApproveGate1}
              onOpenCoverStudio={onOpenCoverStudio}
            />
          )}

          {activeStep === 3 && (
            <WizardStep3Voice
              episodeId={detail.episode.id}
              script={scriptDraft}
              brandDefaultVoice={detail.brand.profile.audio.voice}
              brandDefaultTempo={detail.brand.profile.audio.tempo}
              audioConfig={audioConfigDraft}
              audioArtifact={audioArtifact}
              audioApproved={detail.episode.audioApproved}
              scriptApproved={detail.episode.scriptApproved}
              aiMode={aiStatus?.mode ?? 'api'}
              normalizedPreview={normalizedPreview}
              busyTts={busyTts}
              busyApprove={busyApprove2}
              onChangeAudioConfig={setAudioConfigDraft}
              onChangeSegmentText={(idx, text) => {
                const next = [...scriptDraft.segments];
                next[idx] = { ...next[idx], text };
                setScriptDraft({ ...scriptDraft, segments: next });
              }}
              onPreviewNormalized={() => {
                void studioApi
                  .normalizePreview(
                    detail.episode.id,
                    scriptDraft.segments.map((s) => s.text).join(' ')
                  )
                  .then((r) => setNormalizedPreview(r.normalizedText));
              }}
              onGenerateTts={() => void handleGenerateTts()}
              onUploadHumanAudio={(file) => void handleUploadHumanAudio(file)}
              onSaveMinorNarration={() => void handleSaveDraft(true)}
              onApproveGate2={(review) => void handleApproveGate2(review)}
            />
          )}

          {activeStep === 4 && (
            <WizardStep4Pipeline
              detail={detail}
              flowStatus={flowStatus}
              captionsDraft={captionsDraft}
              showSafeZone={showSafeZone}
              qaReport={qaReport}
              qaBusy={qaBusy}
              pkgResult={pkgResult}
              pkgBusy={pkgBusy}
              publishedAtInput={publishedAtInput}
              postUrlInput={postUrlInput}
              viewsInput={viewsInput}
              likesInput={likesInput}
              commentsInput={commentsInput}
              sharesInput={sharesInput}
              savesInput={savesInput}
              metricsNotes={metricsNotes}
              onChangeCaptionsDraft={setCaptionsDraft}
              onToggleSafeZone={() => setShowSafeZone((v) => !v)}
              onStartPipeline={() => {
                void studioApi
                  .startPipeline(detail.episode.id)
                  .then(() => refreshDetail(detail.episode.id, false))
                  .catch((err) =>
                    setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) })
                  );
              }}
              onResumePipeline={() => {
                void studioApi
                  .resumePipeline(detail.episode.id)
                  .then(() => refreshDetail(detail.episode.id, false))
                  .catch((err) =>
                    setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) })
                  );
              }}
              onCancelPipeline={() => {
                void studioApi
                  .cancelPipeline(detail.episode.id)
                  .then(() => refreshDetail(detail.episode.id, false))
                  .catch((err) =>
                    setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) })
                  );
              }}
              onRegenerateShot={(shotKey) => {
                void studioApi
                  .regenerateShot(detail.episode.id, shotKey)
                  .then(() => {
                    setMsg({ type: 'ok', text: `بازتولید شات ${shotKey} شروع شد.` });
                    return refreshDetail(detail.episode.id, false);
                  })
                  .catch((err) =>
                    setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) })
                  );
              }}
              onSaveTimestamps={() => {
                void studioApi
                  .saveTimestamps(detail.episode.id, captionsDraft)
                  .then(() => refreshDetail(detail.episode.id, false))
                  .then(() => setMsg({ type: 'ok', text: 'تایم‌کدهای ویرایش‌شده ذخیره شد.' }))
                  .catch((err) =>
                    setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) })
                  );
              }}
              onRunQa={() => {
                setQaBusy(true);
                void studioApi
                  .runQa(detail.episode.id)
                  .then(setQaReport)
                  .catch((err) =>
                    setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) })
                  )
                  .finally(() => setQaBusy(false));
              }}
              onBuildPackage={() => {
                setPkgBusy(true);
                void studioApi
                  .buildPackage(detail.episode.id, false)
                  .then((res) => {
                    setPkgResult(res);
                    setMsg({ type: 'ok', text: 'بستهٔ خروجی آمادهٔ آپلود ساخته شد!' });
                    return refreshDetail(detail.episode.id, false);
                  })
                  .catch((err) =>
                    setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) })
                  )
                  .finally(() => setPkgBusy(false));
              }}
              onCopyCaption={() => {
                const captionText = detail.episode.caption ?? scriptDraft.caption ?? '';
                const tags = (detail.episode.hashtags ?? scriptDraft.hashtags)
                  .map((t) => (t.startsWith('#') ? t : `#${t}`))
                  .join(' ');
                const full = tags ? `${captionText}\n\n${tags}` : captionText;
                void navigator.clipboard
                  .writeText(full)
                  .then(() => setMsg({ type: 'ok', text: 'کپشن و هشتگ‌ها در کلیپ‌بورد کپی شدند.' }));
              }}
              onSavePublish={(e) => void handleSavePublish(e)}
              onChangePublishField={(field, value) => {
                if (field === 'publishedAt') setPublishedAtInput(value);
                else if (field === 'postUrl') setPostUrlInput(value);
                else if (field === 'views') setViewsInput(value);
                else if (field === 'likes') setLikesInput(value);
                else if (field === 'comments') setCommentsInput(value);
                else if (field === 'shares') setSharesInput(value);
                else if (field === 'saves') setSavesInput(value);
                else setMetricsNotes(value);
              }}
              onRefresh={() => void refreshDetail(detail.episode.id, false)}
              onError={(text) => setMsg({ type: 'err', text })}
              onInfo={(text) => setMsg({ type: 'ok', text })}
            />
          )}
          <div className="mt-6">
            <CharactersPanel
              brandSlug={detail.brand.slug}
              episodeId={detail.episode.id}
              refreshTrigger={detail.episode.script?.title ?? detail.episode.id}
            />
          </div>
        </>
      )}
    </div>
  );
};
