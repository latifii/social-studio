import React, { useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  Eye,
  Film,
  Loader2,
  Package,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Square,
} from 'lucide-react';
import type { CaptionWord, PipelineStage, PipelineState } from '@studio/schema';
import { DynamicCover } from '@remotion-src/cover-system/DynamicCover';
import { ExplainerReel } from '@remotion-src/formats/ExplainerReel';
import { ListicleReel } from '@remotion-src/formats/ListicleReel';
import {
  EpisodeDetailResponse,
  FlowStatus,
  PackageBuildResponse,
  QaReportResponse,
  studioApi,
} from '../../api/client';

const PIPELINE_STAGES: Array<{ id: PipelineStage; label: string }> = [
  { id: 'align', label: '۱. تایم‌کد (Gemini)' },
  { id: 'media_gen', label: '۲. ساخت مدیا در Flow' },
  { id: 'render_cover', label: '۳. رندر کاور' },
  { id: 'render_video', label: '۴. رندر ویدیو' },
  { id: 'qa', label: '۵. کنترل کیفیت QA' },
  { id: 'package', label: '۶. ساخت ZIP' },
];

function stageIndex(stage: PipelineStage): number {
  if (stage === 'done') return PIPELINE_STAGES.length;
  const idx = PIPELINE_STAGES.findIndex((s) => s.id === stage);
  return idx;
}

export const WizardStep4Pipeline: React.FC<{
  detail: EpisodeDetailResponse;
  flowStatus: FlowStatus | null;
  captionsDraft: CaptionWord[];
  showSafeZone: boolean;
  qaReport: QaReportResponse | null;
  qaBusy: boolean;
  pkgResult: PackageBuildResponse | null;
  pkgBusy: boolean;
  publishedAtInput: string;
  postUrlInput: string;
  viewsInput: string;
  likesInput: string;
  commentsInput: string;
  sharesInput: string;
  savesInput: string;
  metricsNotes: string;
  onChangeCaptionsDraft: (next: CaptionWord[]) => void;
  onToggleSafeZone: () => void;
  onStartPipeline: () => void;
  onResumePipeline: () => void;
  onCancelPipeline: () => void;
  onRegenerateShot: (shotKey: string) => void;
  onSaveTimestamps: () => void;
  onRunQa: () => void;
  onBuildPackage: () => void;
  onCopyCaption: () => void;
  onSavePublish: (e: React.FormEvent) => void;
  onChangePublishField: (
    field:
      | 'publishedAt'
      | 'postUrl'
      | 'views'
      | 'likes'
      | 'comments'
      | 'shares'
      | 'saves'
      | 'notes',
    value: string
  ) => void;
  onRefresh: () => void;
  onError: (msg: string) => void;
  onInfo: (msg: string) => void;
}> = ({
  detail,
  flowStatus,
  captionsDraft,
  showSafeZone,
  qaReport,
  qaBusy,
  pkgResult,
  pkgBusy,
  publishedAtInput,
  postUrlInput,
  viewsInput,
  likesInput,
  commentsInput,
  sharesInput,
  savesInput,
  metricsNotes,
  onChangeCaptionsDraft,
  onToggleSafeZone,
  onStartPipeline,
  onResumePipeline,
  onCancelPipeline,
  onRegenerateShot,
  onSaveTimestamps,
  onRunQa,
  onBuildPackage,
  onCopyCaption,
  onSavePublish,
  onChangePublishField,
  onRefresh,
  onError,
  onInfo,
}) => {
  const [nextAccountLabel, setNextAccountLabel] = useState(
    flowStatus?.activeFlowAccountLabel || 'flow-2'
  );
  const [resumingFlow, setResumingFlow] = useState(false);
  const [previewMode, setPreviewMode] = useState<'live' | 'rendered'>('live');

  const videoInputProps = useMemo(() => {
    if (!detail.previewVideoProps) return null;
    return {
      ...detail.previewVideoProps,
      format: (detail.episode.formatId === 'ListicleReel' ? 'ListicleReel' : 'ExplainerReel') as
        | 'ListicleReel'
        | 'ExplainerReel',
      showSafeZoneGuides: showSafeZone,
    };
  }, [detail.previewVideoProps, detail.episode.formatId, showSafeZone]);

  const coverInputProps = useMemo(() => {
    if (!detail.previewCoverProps) return null;
    return {
      ...detail.previewCoverProps,
      showGuides: showSafeZone,
    };
  }, [detail.previewCoverProps, showSafeZone]);

  const pipelineState: PipelineState = detail.episode.pipelineState;
  const activeStageIdx = stageIndex(pipelineState.stage);
  const failedStageIdx = pipelineState.failedStage ? stageIndex(pipelineState.failedStage) : -1;
  const failedStageLabel = pipelineState.failedStage
    ? PIPELINE_STAGES.find((s) => s.id === pipelineState.failedStage)?.label
    : undefined;
  const isPausedForFlow =
    pipelineState.stage === 'paused_for_flow' || Boolean(flowStatus?.mediaQueuePaused);

  const assetArtifacts = detail.artifacts.filter((a) => a.step === 'assets');
  const renderedVideo = detail.artifacts.find((a) => a.step === 'video');
  const renderedCover = detail.artifacts.find((a) => a.step === 'cover');
  const packageArt = detail.artifacts.find((a) => a.step === 'package');
  const activeJobs = detail.jobs.filter((j) => j.status === 'queued' || j.status === 'running');
  const hasPartialProgress =
    assetArtifacts.length > 0 ||
    captionsDraft.length > 0 ||
    Boolean(renderedCover) ||
    Boolean(renderedVideo);
  const canResumeFromFailure =
    !pipelineState.active &&
    (pipelineState.stage === 'failed' ||
      (pipelineState.stage === 'idle' && (Boolean(pipelineState.lastError) || hasPartialProgress)));

  const galleryShotKeys = Array.from(
    new Set([
      ...assetArtifacts.map((a) => a.shotKey).filter((k): k is string => Boolean(k)),
      ...detail.episode.script?.scenes
        .filter((sc) => (sc.kind === 'clip' || sc.kind === 'still') && sc.shotKey)
        .map((sc) => sc.shotKey!) ?? [],
      ...(detail.episode.coverProps ? ['cover'] : []),
    ])
  );

  async function handleAccountSwitchedAndResume() {
    setResumingFlow(true);
    try {
      await studioApi.accountSwitched({
        accountLabel: nextAccountLabel.trim() || 'flow-2',
        resumeNeedsReview: true,
      });
      onResumePipeline();
      onInfo('اکانت ثبت شد و خط تولید از همان شات متوقف‌شده ادامه یافت.');
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setResumingFlow(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live 6-Stage Pipeline Bar */}
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-white">
              قدم ۴ — خط تولید خودکار و تحویل نهایی
            </h3>
            <p className="text-xs text-slate-400">
              تطبیق تایم‌کد، ساخت شات‌ها و تصویر خام کاور در Flow، رندر Remotion، QA و ساخت بستهٔ ZIP.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {pipelineState.active ? (
              <button
                type="button"
                onClick={onCancelPipeline}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-600"
              >
                <Square className="h-3.5 w-3.5" />
                توقف خط تولید
              </button>
            ) : canResumeFromFailure ? (
              <>
                <button
                  type="button"
                  onClick={onResumePipeline}
                  disabled={!detail.episode.scriptApproved || !detail.episode.audioApproved}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  ادامه از جای خطا (حفظ فایل‌های ساخته‌شده)
                </button>
                <button
                  type="button"
                  onClick={onStartPipeline}
                  disabled={!detail.episode.scriptApproved || !detail.episode.audioApproved}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                  شروع مجدد (با کش)
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onStartPipeline}
                disabled={!detail.episode.scriptApproved || !detail.episode.audioApproved}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" />
                {pipelineState.stage === 'done' ? 'اجرای مجدد خط تولید' : 'شروع ساخت خودکار'}
              </button>
            )}
          </div>
        </div>

        {/* 6 Stages Visual Stepper */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {PIPELINE_STAGES.map((st, idx) => {
            const isFailedHere =
              pipelineState.stage === 'failed' && pipelineState.failedStage === st.id;
            const isDone =
              pipelineState.stage === 'done' ||
              (pipelineState.stage === 'failed'
                ? failedStageIdx > idx
                : activeStageIdx > idx);
            const isCurrent = pipelineState.stage === st.id;
            const isPausedHere = isPausedForFlow && st.id === 'media_gen';
            return (
              <div
                key={st.id}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  isPausedHere
                    ? 'border-amber-600 bg-amber-950/60 text-amber-200'
                    : isFailedHere
                      ? 'border-rose-600 bg-rose-950/70 text-rose-200'
                      : isDone
                        ? 'border-emerald-700 bg-emerald-950/60 text-emerald-200'
                        : isCurrent
                          ? 'border-indigo-500 bg-indigo-950/70 text-indigo-100'
                          : 'border-slate-800 bg-slate-950 text-slate-500'
                }`}
              >
                {isFailedHere ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                ) : isDone ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : isCurrent && pipelineState.active ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
                ) : (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-current opacity-50" />
                )}
                <span className="truncate">{st.label}</span>
              </div>
            );
          })}
        </div>

        {pipelineState.lastError && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-800 bg-rose-950/60 px-4 py-3 text-xs text-rose-200">
            <div className="space-y-1">
              <div className="font-bold text-rose-100">
                {failedStageLabel ? `خطا در مرحله «${failedStageLabel}»` : 'خطا در خط تولید'}
              </div>
              <div className="font-mono text-[11px] text-rose-200/90" dir="ltr">
                {pipelineState.lastError}
              </div>
              <div className="text-[11px] text-rose-300/80">
                فایل‌ها و شات‌هایی که تا اینجا ساخته شده‌اند در کش ذخیره هستند و در ادامه دوباره ساخته نمی‌شوند.
              </div>
            </div>
            {!pipelineState.active && !isPausedForFlow && (
              <button
                type="button"
                onClick={onResumePipeline}
                disabled={!detail.episode.scriptApproved || !detail.episode.audioApproved}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                تلاش مجدد و ادامه از همین مرحله
              </button>
            )}
          </div>
        )}

        {activeJobs.length > 0 && (
          <div className="flex flex-wrap gap-2 text-xs">
            {activeJobs.map((j) => (
              <span
                key={j.id}
                className="rounded-lg border border-indigo-800 bg-indigo-950/50 px-3 py-1 text-indigo-200"
              >
                {j.type} — {j.progressPct}%
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Paused for Flow Banner */}
      {isPausedForFlow && (
        <div className="space-y-3 rounded-2xl border border-amber-600 bg-amber-950/40 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <h4 className="text-sm font-bold text-amber-100">
                صف مدیا در Google Flow متوقف شده است (نیاز به ورود یا تعویض اکانت)
              </h4>
              <p className="mt-1 text-xs text-amber-200/90">
                پنجرهٔ Chrome متصل به Flow را باز کنید، با اکانت گوگل بعدی وارد شوید و سپس برچسب اکانت جدید را وارد کرده و دکمهٔ ادامه را بزنید تا از همان شات متوقف‌شده ادامه پیدا کند.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={nextAccountLabel}
              onChange={(e) => setNextAccountLabel(e.target.value)}
              placeholder="flow-2"
              className="w-40 rounded-lg border border-amber-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              disabled={resumingFlow}
              onClick={() => void handleAccountSwitchedAndResume()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {resumingFlow ? 'در حال ادامه...' : 'اکانت را در کروم عوض کردم، ادامه بده'}
            </button>
          </div>
        </div>
      )}

      {/* Generated Shots Gallery + Single Shot Regeneration */}
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-white">گالری شات‌های تولیدشده و بازتولید تکی</h4>
          <span className="text-xs text-slate-400">
            با «بازتولید این شات» فقط همان شات ساخته می‌شود و بقیه از کش `input_hash` حفظ می‌شوند.
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {galleryShotKeys.map((shotKey) => {
            const art = assetArtifacts.find((a) => a.shotKey === shotKey);
            return (
              <div
                key={shotKey}
                className="flex flex-col justify-between overflow-hidden rounded-xl border border-slate-800 bg-slate-950 p-2"
              >
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <strong className="font-mono text-indigo-300">{shotKey}</strong>
                    <span className="text-slate-500">
                      {art ? (art.mimeType.startsWith('video/') ? 'ویدیو' : 'تصویر') : 'در انتظار'}
                    </span>
                  </div>
                  {art ? (
                    art.mimeType.startsWith('image/') ? (
                      <img
                        src={art.url}
                        alt={shotKey}
                        className="h-36 w-full rounded-lg object-cover"
                      />
                    ) : (
                      <video
                        src={art.url}
                        controls
                        className="h-36 w-full rounded-lg object-cover"
                      />
                    )
                  ) : (
                    <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-slate-800 text-xs text-slate-500">
                      بدون فایل
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={pipelineState.active}
                  onClick={() => onRegenerateShot(shotKey)}
                  className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-indigo-600 hover:text-white disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" />
                  بازتولید این شات
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Remotion Previews (Video + Cover) & Timestamps Editor */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-sm font-bold text-white">
              <Film className="h-4 w-4 text-indigo-400" />
              پیش‌نمایش زنده Remotion (ویدیو و کاور)
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              {(renderedVideo || renderedCover) && (
                <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('live')}
                    className={`rounded-md px-2.5 py-1 font-semibold ${
                      previewMode === 'live'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    پیش‌نمایش زنده
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('rendered')}
                    className={`rounded-md px-2.5 py-1 font-semibold ${
                      previewMode === 'rendered'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    خروجی نهایی رندرشده
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={onToggleSafeZone}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs ${
                  showSafeZone
                    ? 'border-rose-500 bg-rose-950/60 text-rose-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Safe Zone
              </button>
            </div>
          </div>

          {previewMode === 'rendered' && (renderedVideo || renderedCover) ? (
            <div className="flex flex-wrap justify-center gap-4">
              {renderedVideo && (
                <div className="overflow-hidden rounded-2xl border border-slate-700 bg-black shadow-2xl">
                  <video
                    key={renderedVideo.id}
                    src={renderedVideo.url}
                    controls
                    playsInline
                    style={{ width: 270, height: 480, objectFit: 'cover' }}
                  />
                </div>
              )}
              {renderedCover && (
                <div className="overflow-hidden rounded-2xl border border-slate-700 bg-black shadow-2xl">
                  <img
                    key={renderedCover.id}
                    src={renderedCover.url}
                    alt="Rendered cover"
                    style={{ width: 270, height: 480, objectFit: 'cover' }}
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap justify-center gap-4">
              {videoInputProps ? (
                <div
                  dir="ltr"
                  className="overflow-hidden rounded-2xl border border-slate-700 bg-black shadow-2xl"
                >
                  <Player
                    component={
                      detail.episode.formatId === 'ListicleReel' ? ListicleReel : ExplainerReel
                    }
                    inputProps={videoInputProps}
                    durationInFrames={Math.max(
                      30,
                      Math.ceil((videoInputProps.durationMs / 1000) * 30)
                    )}
                    compositionWidth={1080}
                    compositionHeight={1920}
                    fps={30}
                    controls
                    initiallyShowControls
                    style={{ width: 270, height: 480 }}
                  />
                </div>
              ) : (
                <div className="flex h-80 w-60 items-center justify-center rounded-2xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">
                  پس از آماده شدن صدا و شات‌ها، پیش‌نمایش ویدیو نمایش داده می‌شود.
                </div>
              )}

              {coverInputProps ? (
                <div
                  dir="ltr"
                  className="overflow-hidden rounded-2xl border border-slate-700 bg-black shadow-2xl"
                >
                  <Player
                    component={DynamicCover}
                    inputProps={coverInputProps}
                    durationInFrames={1}
                    compositionWidth={1080}
                    compositionHeight={1920}
                    fps={30}
                    style={{ width: 270, height: 480 }}
                  />
                </div>
              ) : (
                <div className="flex h-80 w-60 items-center justify-center rounded-2xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">
                  پس از تولید تصویر خام کاور، پیش‌نمایش زنده کاور نمایش داده می‌شود.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Manual Timestamps Fine-Tuning */}
        <div className="lg:col-span-5 space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-white">
              تایم‌کد کلمات ({captionsDraft.length} کلمه)
            </span>
            <button
              type="button"
              onClick={onSaveTimestamps}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600"
            >
              <Save className="h-3.5 w-3.5" />
              ذخیره تایم‌کدها
            </button>
          </div>
          <div className="max-h-96 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950">
            <table className="w-full text-right text-xs">
              <thead className="sticky top-0 bg-slate-900 text-slate-400">
                <tr>
                  <th className="p-2">کلمه</th>
                  <th className="p-2">شروع</th>
                  <th className="p-2">پایان</th>
                  <th className="p-2">بخش</th>
                </tr>
              </thead>
              <tbody>
                {captionsDraft.map((w, idx) => (
                  <tr key={idx} className="border-t border-slate-800/70">
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={w.text}
                        onChange={(e) => {
                          const next = [...captionsDraft];
                          next[idx] = { ...w, text: e.target.value };
                          onChangeCaptionsDraft(next);
                        }}
                        className="w-full rounded bg-slate-900 px-2 py-1 text-white"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        value={w.startMs}
                        onChange={(e) => {
                          const next = [...captionsDraft];
                          next[idx] = { ...w, startMs: Number(e.target.value) || 0 };
                          onChangeCaptionsDraft(next);
                        }}
                        className="w-16 rounded bg-slate-900 px-2 py-1 text-white"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        value={w.endMs}
                        onChange={(e) => {
                          const next = [...captionsDraft];
                          next[idx] = { ...w, endMs: Number(e.target.value) || 0 };
                          onChangeCaptionsDraft(next);
                        }}
                        className="w-16 rounded bg-slate-900 px-2 py-1 text-white"
                      />
                    </td>
                    <td className="p-1.5 font-mono text-slate-400" dir="ltr">
                      {w.segmentId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* QA Report + Export Bundle + Manual Publish */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 className="flex items-center gap-2 text-sm font-bold text-white">
              <ClipboardCheck className="h-4 w-4 text-emerald-400" />
              کنترل کیفیت خودکار (QA با FFmpeg)
            </h4>
            <button
              type="button"
              onClick={onRunQa}
              disabled={qaBusy}
              className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              {qaBusy ? 'در حال بررسی...' : 'اجرای بررسی QA'}
            </button>
          </div>
          {qaReport ? (
            <div className="space-y-2">
              {qaReport.checks.map((chk) => (
                <div
                  key={chk.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-200">{chk.label}</div>
                    <div className="mt-0.5 text-slate-400">{chk.details}</div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 font-semibold ${
                      chk.status === 'pass'
                        ? 'border border-emerald-700 bg-emerald-950 text-emerald-300'
                        : chk.status === 'warn'
                          ? 'border border-amber-700 bg-amber-950 text-amber-300'
                          : 'border border-rose-700 bg-rose-950 text-rose-300'
                    }`}
                  >
                    {chk.status === 'pass' ? 'تأیید' : chk.status === 'warn' ? 'هشدار' : 'خطا'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              برای مشاهدهٔ جزئیات رزولوشن، بلندی صدا (`-14 LUFS`) و بررسی کپشن، دکمهٔ بالا را بزنید.
            </p>
          )}
        </div>

        <div className="lg:col-span-6 space-y-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <h4 className="flex items-center gap-2 text-sm font-bold text-white">
              <Package className="h-4 w-4 text-indigo-400" />
              بستهٔ خروجی آمادهٔ آپلود و ثبت انتشار
            </h4>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onCopyCaption}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
              >
                <Copy className="h-3.5 w-3.5" />
                کپی کپشن
              </button>
              <button
                type="button"
                onClick={onBuildPackage}
                disabled={pkgBusy || !renderedVideo || !renderedCover}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                <Package className="h-3.5 w-3.5" />
                {pkgBusy ? 'در حال ساخت...' : 'ساخت مجدد ZIP'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            {(pkgResult?.zipUrl || packageArt?.url) && (
              <a
                href={pkgResult?.zipUrl ?? `${packageArt?.url}?download=1`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700/80 px-3 py-1.5 font-semibold text-white hover:bg-emerald-600"
              >
                <Download className="h-3.5 w-3.5" />
                دانلود export-bundle.zip
              </a>
            )}
            {renderedVideo && (
              <a
                href={`${renderedVideo.url}?download=1`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200 hover:border-indigo-500"
              >
                final.mp4
              </a>
            )}
            {renderedCover && (
              <a
                href={`${renderedCover.url}?download=1`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200 hover:border-indigo-500"
              >
                cover.png
              </a>
            )}
            {(pkgResult?.captionUrl || detail.episode.captionTxtUrl) && (
              <a
                href={pkgResult?.captionUrl ?? `${detail.episode.captionTxtUrl}?download=1`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200 hover:border-indigo-500"
              >
                caption.txt
              </a>
            )}
          </div>

          <form onSubmit={onSavePublish} className="space-y-3 border-t border-slate-800 pt-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
                <Send className="h-3.5 w-3.5 text-indigo-400" />
                ثبت دستی انتشار و آمار ۷ روزه
              </span>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-700"
              >
                <Save className="h-3 w-3" />
                ثبت انتشار
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="datetime-local"
                dir="ltr"
                value={publishedAtInput}
                onChange={(e) => onChangePublishField('publishedAt', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              />
              <input
                type="url"
                dir="ltr"
                value={postUrlInput}
                onChange={(e) => onChangePublishField('postUrl', e.target.value)}
                placeholder="https://www.instagram.com/reel/..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <input
                type="number"
                min={0}
                placeholder="Views"
                value={viewsInput}
                onChange={(e) => onChangePublishField('views', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              />
              <input
                type="number"
                min={0}
                placeholder="Likes"
                value={likesInput}
                onChange={(e) => onChangePublishField('likes', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              />
              <input
                type="number"
                min={0}
                placeholder="Comments"
                value={commentsInput}
                onChange={(e) => onChangePublishField('comments', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              />
              <input
                type="number"
                min={0}
                placeholder="Shares"
                value={sharesInput}
                onChange={(e) => onChangePublishField('shares', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              />
              <input
                type="number"
                min={0}
                placeholder="Saves"
                value={savesInput}
                onChange={(e) => onChangePublishField('saves', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              />
            </div>

            <input
              type="text"
              value={metricsNotes}
              onChange={(e) => onChangePublishField('notes', e.target.value)}
              placeholder="یادداشت تحلیل ۷ روزه..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            />
          </form>
        </div>
      </div>
    </div>
  );
};
