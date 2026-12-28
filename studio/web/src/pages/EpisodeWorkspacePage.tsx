import React, { useEffect, useState } from 'react';
import { Check, Plus, Lightbulb, ScrollText, Mic2, Clapperboard, Users, ChevronDown, Trash2 } from 'lucide-react';
import { CharactersPanel } from '../components/CharactersPanel';
import { Dialog } from '../components/Dialog';
import type {
  CaptionWord,
  CoverProps,
  EpisodeAudioConfig,
  EpisodeBrief,
  VisualMix,
  Script,
} from '@studio/schema';
import {
  AiProviderStatus,
  BrandListItem,
  EpisodeDetailResponse,
  FlowStatus,
  PackageBuildResponse,
  StudioSseEvent,
  ensureMediaNonce,
  studioApi,
} from '../api/client';
import { WizardStep1Brief } from '../components/episode/WizardStep1Brief';
import { WizardStep2Review } from '../components/episode/WizardStep2Review';
import { WizardStep3Voice } from '../components/episode/WizardStep3Voice';
import { WizardStep4Pipeline } from '../components/episode/WizardStep4Pipeline';

type WizardStepId = 1 | 2 | 3 | 4;

const WIZARD_STEPS = [
  { id: 1, title: 'ایده و منابع', icon: Lightbulb },
  { id: 2, title: 'سناریو و کاور', icon: ScrollText },
  { id: 3, title: 'استودیوی صدا', icon: Mic2 },
  { id: 4, title: 'ساخت و تحویل', icon: Clapperboard },
] as const;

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
  episodeId: string;
  onCreate: (slug: string) => void;
  lastEvent: StudioSseEvent | null;
  flowStatus?: FlowStatus | null;
  aiStatus?: AiProviderStatus | null;
  onOpenCoverStudio: (episodeId: string) => void;
}> = ({ episodeId: selectedEpId, onCreate, lastEvent, flowStatus = null, aiStatus = null, onOpenCoverStudio }) => {
  const [detail, setDetail] = useState<EpisodeDetailResponse | null>(null);
  const [mediaNonce, setMediaNonce] = useState<string | null>(null);

  const [activeStep, setActiveStep] = useState<WizardStepId>(1);
  const [loadFailed, setLoadFailed] = useState(false);

  const [briefDraft, setBriefDraft] = useState<EpisodeBrief>(createEmptyBrief('قسمت جدید'));
  const [scriptDraft, setScriptDraft] = useState<Script>(createEmptyScript('قسمت جدید'));
  const [hashtagsText, setHashtagsText] = useState('#ریلز');
  const [coverDraft, setCoverDraft] = useState<CoverProps>(createDefaultCoverProps(undefined, 'قسمت جدید'));
  const [audioConfigDraft, setAudioConfigDraft] = useState<EpisodeAudioConfig>({ source: 'tts' });
  const [captionsDraft, setCaptionsDraft] = useState<CaptionWord[]>([]);
  const loadedCaptions = React.useRef('');
  const [normalizedPreview, setNormalizedPreview] = useState<string | null>(null);

  const [generatingScript, setGeneratingScript] = useState(false);
  const [revisingScript, setRevisingScript] = useState(false);
  const [sendingAudio, setSendingAudio] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [pollError, setPollError] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const voiceJob = detail?.jobs.find(j => j.type === 'tts' && ['running', 'queued'].includes(j.status))
    ?? detail?.jobs.find(j => j.type === 'tts');
  const activeJobId = voiceJob && ['running', 'queued'].includes(voiceJob.status) ? voiceJob.id : undefined;
  const busyTts = sendingAudio || !!activeJobId;
  const requestId = React.useRef(0);
  const episodeRef = React.useRef(selectedEpId);
  episodeRef.current = selectedEpId;
  const [busyApprove2, setBusyApprove2] = useState(false);

  const [showSafeZone, setShowSafeZone] = useState(false);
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    void ensureMediaNonce().then(setMediaNonce).catch(() => undefined);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeStep]);

  async function refreshDetail(epId: string, resetWizardStep = false) {
    if (!epId) {
      setDetail(null);
      return;
    }
    if (episodeRef.current !== epId) return;
    const serial = ++requestId.current;
    const d = await studioApi.getEpisode(epId, activeJobId || sendingAudio ? 20000 : undefined);
    if (episodeRef.current !== epId || serial !== requestId.current) return;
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
    // Saving a style or receiving unrelated job events must not discard timing edits.
    const firstLoad = !loadedCaptions.current;
    const captionRevision = epId + ':' + d.artifacts.find(a => a.step === 'timestamps')?.id;
    if (loadedCaptions.current !== captionRevision || resetWizardStep) {
      loadedCaptions.current = captionRevision;
      setCaptionsDraft(d.captions);
    }
    setPublishedAtInput(d.episode.publishedAt ? d.episode.publishedAt.slice(0, 16) : '');
    setPostUrlInput(d.episode.postUrl ?? '');
    setViewsInput(d.episode.manualMetrics?.views !== undefined ? String(d.episode.manualMetrics.views) : '');
    setLikesInput(d.episode.manualMetrics?.likes !== undefined ? String(d.episode.manualMetrics.likes) : '');
    setCommentsInput(d.episode.manualMetrics?.comments !== undefined ? String(d.episode.manualMetrics.comments) : '');
    setSharesInput(d.episode.manualMetrics?.shares !== undefined ? String(d.episode.manualMetrics.shares) : '');
    setSavesInput(d.episode.manualMetrics?.saves !== undefined ? String(d.episode.manualMetrics.saves) : '');
    setMetricsNotes(d.episode.manualMetrics?.notes ?? '');

    if (resetWizardStep || firstLoad) {
      setPkgResult(null);
      setNormalizedPreview(null);
      setActiveStep(detectInitialStep(d));
    }
  }

  useEffect(() => {
    setAudioError('');
    setNormalizedPreview(null);
    void refreshDetail(selectedEpId, true).catch(() => setLoadFailed(true));
  }, [selectedEpId]);

  useEffect(() => {
    if (!lastEvent || !selectedEpId) return;
    if (lastEvent.type === 'connected' && detail?.episode.pipelineState.active) {
      // The server may have recovered interrupted work while SSE was offline.
      void refreshDetail(selectedEpId, false).catch(() => setLoadFailed(true));
    } else if (lastEvent.type === 'episode:updated' && lastEvent.episodeId === selectedEpId) {
      void refreshDetail(selectedEpId, false);
    } else if (lastEvent.type === 'job:updated') {
      const job = lastEvent.job as { episodeId?: string } | undefined;
      if (job?.episodeId === selectedEpId) {
        void refreshDetail(selectedEpId, false);
      }
    }
  }, [lastEvent, selectedEpId]);

  // SSE is the fast path. Poll the individual job if an event is lost or the tab reloads.
  useEffect(() => {
    setPollError(false);
    if (!activeJobId || !selectedEpId || detail?.episode.id !== selectedEpId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const { job } = await studioApi.getJob(activeJobId!);
        if (stopped) return;
        if (job.status !== 'running' && job.status !== 'queued') {
          await refreshDetail(selectedEpId, false);
        } else {
          setDetail(old => old && { ...old, jobs: old.jobs.map(j => j.id === job.id && ['queued', 'running'].includes(j.status) ? job : j) });
        }
        if (!stopped) setPollError(false);
      } catch {
        if (!stopped) setPollError(true);
      }
      if (!stopped) timer = setTimeout(check, 3000);
    }
    timer = setTimeout(check, 2500);
    return () => { stopped = true; clearTimeout(timer); };
  }, [selectedEpId, activeJobId, detail?.episode.id]);

  async function cancelVoice() {
    if (!activeJobId || cancelling) return;
    setCancelling(true);
    setAudioError('');
    try {
      await studioApi.cancelJob(activeJobId);
      await refreshDetail(selectedEpId, false);
    } catch {
      setAudioError('لغو درخواست تأیید نشد. اتصال به استودیو را بررسی کنید.');
    } finally { setCancelling(false); }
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

  async function handleReviseWithAi(feedback: string, sceneMix?: VisualMix) {
    if (!selectedEpId) return;
    setRevisingScript(true);
    setMsg(null);
    try {
      const savedOk = await handleSaveDraft(false);
      if (!savedOk) return;
      const rev = sceneMix
        ? await studioApi.rearrangeScenes(selectedEpId, sceneMix)
        : await studioApi.reviseScript(selectedEpId, feedback);
      await refreshDetail(selectedEpId, false);
      setMsg({
        type: 'ok',
        text: sceneMix ? 'سکانس‌ها با ترکیب جدید تنظیم شدند. متن نریشن و کاور حفظ شدند.' : `دستور اصلاحی اعمال شد (تخمین مدت: ${rev.estimatedDurationSec} ثانیه).`,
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
      setMsg({ type: 'ok', text: 'سناریو تأیید شد. حالا می‌توانید صدا را تنظیم کنید.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  }

  async function handleAudio(file?: File) {
    if (!selectedEpId || busyTts || busyApprove2) return;
    setSendingAudio(true);
    setAudioError('');
    setMsg(null);
    try {
      await studioApi.saveAudioConfig(selectedEpId, { ...audioConfigDraft, source: file ? 'human' : 'tts' });
      if (file) {
        await studioApi.uploadEpisodeAsset(selectedEpId, { step: 'audio', file });
        await refreshDetail(selectedEpId, false);
      } else {
        const payload: Script = { ...scriptDraft, hashtags: parseHashtags() };
        await studioApi.saveScript(selectedEpId, payload, true);
        const { job } = await studioApi.enqueueJob(selectedEpId, 'tts', true);
        setDetail(old => !old || old.episode.id !== job.episodeId || old.jobs.some(j => j.id === job.id)
          ? old : { ...old, jobs: [job, ...old.jobs] });
      }
    } catch (err) {
      setAudioError(err instanceof Error && err.name === 'TimeoutError'
        ? 'استودیو پاسخ نداد. وضعیت درخواست را پس از بررسی اتصال دوباره بررسی کنید.'
        : err instanceof Error ? err.message : String(err));
      if (!file) void refreshDetail(selectedEpId, false).catch(() => setPollError(true));
    } finally { setSendingAudio(false); }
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

  async function handleDeleteEpisode() {
    if (!detail || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await studioApi.deleteEpisode(detail.episode.id);
      setConfirmDelete(false);
      location.hash = 'episodes';
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  }

  const audioArtifact = detail?.artifacts.find((a) => a.step === 'audio');

  return (
    <div className="space-y-6">
      {!detail && (loadFailed
        ? <p className="alert" role="alert">قسمت پیدا نشد یا اتصال قطع شده است. <a href="#episodes">بازگشت به قسمت‌ها</a></p>
        : <p role="status">در حال بارگذاری قسمت…</p>)}
      {detail && <div className="editor-title">
        <div>
          <p>{detail.brand.name} / قسمت {detail.episode.episodeNumber.toLocaleString('fa-IR')}</p>
          <h2>{detail.episode.title}</h2>
        </div>
        <div className="editor-actions">
          <button
            type="button"
            className="ghost-btn danger"
            onClick={() => { setDeleteError(''); setConfirmDelete(true); }}
          >
            <Trash2 />حذف قسمت
          </button>
          <button className="primary" onClick={() => onCreate(detail.brand.slug)}><Plus />قسمت جدید</button>
        </div>
      </div>}
      {detail && confirmDelete && (
        <Dialog title="حذف قسمت" onClose={() => { if (!deleting) setConfirmDelete(false); }}>
          <div className="confirm-delete">
            <p>آیا از حذف قسمت <strong>«{detail.episode.title}»</strong> مطمئن هستید؟</p>
            <p className="confirm-note">سناریو، فایل‌های صوتی، ویدیو، کاور و تمام فایل‌های این قسمت برای همیشه حذف می‌شوند.</p>
            {deleteError && <p className="alert" role="alert">{deleteError}</p>}
            <div className="confirm-actions">
              <button type="button" className="ghost-btn" disabled={deleting} onClick={() => setConfirmDelete(false)}>انصراف</button>
              <button type="button" className="danger-btn" disabled={deleting} onClick={() => void handleDeleteEpisode()}>
                <Trash2 />{deleting ? 'در حال حذف…' : 'حذف قسمت'}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {msg && (
        <div
          role="status" className={`rounded-xl border px-4 py-2.5 text-sm ${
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
          <nav className="steps" aria-label="مراحل ساخت">
            {WIZARD_STEPS.map(({ id, title, icon: Icon }) => {
              const done = [!!detail.episode.script, detail.episode.scriptApproved, detail.episode.audioApproved,
                detail.episode.pipelineState.stage === 'done'][id - 1];
              return <button key={id} onClick={() => setActiveStep(id)}
                aria-current={activeStep === id ? 'step' : undefined}>
                <Icon />{title}
                {done && <Check className="complete" aria-label="تکمیل شده" />}
              </button>;
            })}
          </nav>

          {activeStep === 1 && (
            <WizardStep1Brief
              episodeId={detail.episode.id}
              brief={briefDraft}
              defaultDuration={detail.brand.profile.contentRules.targetDurationSec}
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
              voiceJob={voiceJob}
              sending={sendingAudio}
              connectionLost={pollError}
              audioError={audioError}
              cancelling={cancelling}
              onCancel={() => void cancelVoice()}
              audioReady={detail.steps.some(s => s.step === 'audio' && s.status === 'done')}
              busyApprove={busyApprove2}
              onChangeAudioConfig={next => { setAudioConfigDraft(next); setAudioError(''); }}
              onChangeSegmentText={(idx, text) => {
                setNormalizedPreview(null);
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
                  .then((r) => setNormalizedPreview(r.normalizedText))
                  .catch(() => setAudioError('دریافت متن تلفظ‌شده ممکن نشد. اتصال را بررسی کنید.'));
              }}
              onGenerateTts={() => void handleAudio()}
              onUploadHumanAudio={(file) => void handleAudio(file)}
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
              qaReport={detail.qaReport}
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
                  .then(() => refreshDetail(detail.episode.id, false))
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
          <details className="characters">
            <summary><Users />شخصیت‌های این قسمت<ChevronDown /></summary>
            <CharactersPanel
              brandSlug={detail.brand.slug}
              episodeId={detail.episode.id}
              refreshTrigger={detail.episode.script?.title ?? detail.episode.id}
            />
          </details>
        </>
      )}
    </div>
  );
};
