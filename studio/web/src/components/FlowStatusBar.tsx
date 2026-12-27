import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  KeyRound,
  PlugZap,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings,
  Terminal,
} from 'lucide-react';
import type { AgyEffort, AgySessionStrategy, AiProviderMode } from '@studio/schema';
import { AiProviderStatus, FlowStatus, studioApi } from '../api/client';
import { GoogleDriveSettingsPanel } from './GoogleDriveSettingsPanel';

export const FlowStatusBar: React.FC<{
  flowStatus: FlowStatus | null;
  aiStatus: AiProviderStatus | null;
  sseConnected: boolean;
  onUpdated: (next: FlowStatus) => void;
  onAiUpdated: (next: AiProviderStatus) => void;
}> = ({ flowStatus, aiStatus, sseConnected, onUpdated, onAiUpdated }) => {
  const [openSwitch, setOpenSwitch] = useState(false);
  const [openConfig, setOpenConfig] = useState(false);
  const [openAiConfig, setOpenAiConfig] = useState(false);

  const [accountLabel, setAccountLabel] = useState(
    flowStatus?.activeFlowAccountLabel ?? 'flow-1'
  );
  const [creditsInput, setCreditsInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [mcpCommand, setMcpCommand] = useState('');
  const [mcpArgsText, setMcpArgsText] = useState('');
  const [mcpSource, setMcpSource] = useState<'settings' | 'env' | 'none'>('none');
  const [savingMcp, setSavingMcp] = useState(false);

  const [switchingAiMode, setSwitchingAiMode] = useState(false);
  const [checkingAi, setCheckingAi] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [resettingSessions, setResettingSessions] = useState(false);

  const [agyBinaryPath, setAgyBinaryPath] = useState('agy');
  const [agyModel, setAgyModel] = useState('');
  const [agyEffort, setAgyEffort] = useState<AgyEffort>('');
  const [agyTimeoutSec, setAgyTimeoutSec] = useState(300);
  const [useAgyForAlign, setUseAgyForAlign] = useState(true);
  const [sessionStrategy, setSessionStrategy] = useState<AgySessionStrategy>('fresh');
  const [maxTurnsPerSession, setMaxTurnsPerSession] = useState(3);
  const [autoCleanupSessions, setAutoCleanupSessions] = useState(true);

  async function handleSwitch(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setInfo(null);
    try {
      const credits = creditsInput.trim() === '' ? null : Number(creditsInput);
      const res = await studioApi.accountSwitched({
        accountLabel: accountLabel.trim() || 'flow-1',
        resumeNeedsReview: true,
        creditsRemaining: Number.isFinite(credits) ? credits : null,
      });
      onUpdated(res.status);
      setOpenSwitch(false);
      setInfo(`اکانت به ${res.status.activeFlowAccountLabel} تغییر کرد و صف ازسر گرفته شد.`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckConnection() {
    setChecking(true);
    setErr(null);
    setInfo(null);
    try {
      const res = await studioApi.checkFlowConnection();
      onUpdated(res.status);
      setInfo(
        res.status.connected
          ? 'اتصال به Google Flow برقرار است.'
          : res.status.message || 'مرورگر Flow باز است؛ لطفاً در Chrome وارد اکانت گوگل شوید.'
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setChecking(false);
    }
  }

  async function handleToggleConfig() {
    const next = !openConfig;
    setOpenConfig(next);
    setErr(null);
    if (next) {
      try {
        const cfg = await studioApi.getFlowMcpSettings();
        setMcpCommand(cfg.command);
        setMcpArgsText(cfg.args.join('\n'));
        setMcpSource(cfg.source);
      } catch (e2) {
        setErr(e2 instanceof Error ? e2.message : String(e2));
      }
    }
  }

  async function handleSaveMcpConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingMcp(true);
    setErr(null);
    setInfo(null);
    try {
      const args = mcpArgsText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const res = await studioApi.saveFlowMcpSettings({
        command: mcpCommand.trim(),
        args,
      });
      onUpdated(res.flowStatus);
      setOpenConfig(false);
      setInfo('تنظیمات دستور اجرای flow-mcp ذخیره شد.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setSavingMcp(false);
    }
  }

  function syncAiFormFromStatus(st: AiProviderStatus) {
    setAgyBinaryPath(st.config.agyBinaryPath);
    setAgyModel(st.config.agyModel);
    setAgyEffort(st.config.agyEffort);
    setAgyTimeoutSec(st.config.agyTimeoutSec);
    setUseAgyForAlign(st.config.useAgyForAlign);
    setSessionStrategy(st.config.sessionStrategy);
    setMaxTurnsPerSession(st.config.maxTurnsPerSession);
    setAutoCleanupSessions(st.config.autoCleanupSessions);
  }

  async function handleSwitchAiMode(mode: AiProviderMode) {
    if (aiStatus?.mode === mode) return;
    setSwitchingAiMode(true);
    setErr(null);
    setInfo(null);
    try {
      const res = await studioApi.updateAiProvider({ mode });
      onAiUpdated(res.status);
      syncAiFormFromStatus(res.status);
      setInfo(
        mode === 'agy'
          ? 'موتور هوش مصنوعی به ایجنت AGY تغییر یافت (تولید صدا همچنان با Gemini API است).'
          : 'موتور هوش مصنوعی به Gemini API تغییر یافت.'
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setSwitchingAiMode(false);
    }
  }

  async function handleToggleAiConfig() {
    const next = !openAiConfig;
    setOpenAiConfig(next);
    setErr(null);
    if (next) {
      try {
        const st = await studioApi.getAiStatus();
        onAiUpdated(st);
        syncAiFormFromStatus(st);
      } catch (e2) {
        setErr(e2 instanceof Error ? e2.message : String(e2));
      }
    }
  }

  async function handleCheckAiConnection() {
    setCheckingAi(true);
    setErr(null);
    setInfo(null);
    try {
      const res = await studioApi.checkAiConnection();
      onAiUpdated(res.status);
      if (res.status.agyInstalled && res.status.agyAuthenticated) {
        setInfo('اتصال Antigravity CLI (agy) برقرار و آماده اجرا است.');
      } else {
        setErr(res.status.agyStatusMessage || 'agy متصل نیست.');
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setCheckingAi(false);
    }
  }

  async function handleSaveAiConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingAi(true);
    setErr(null);
    setInfo(null);
    try {
      const res = await studioApi.updateAiProvider({
        agyBinaryPath: agyBinaryPath.trim() || 'agy',
        agyModel: agyModel.trim(),
        agyEffort,
        agyTimeoutSec: Math.min(900, Math.max(30, Number(agyTimeoutSec) || 300)),
        useAgyForAlign,
        sessionStrategy,
        maxTurnsPerSession: Math.min(10, Math.max(1, Number(maxTurnsPerSession) || 3)),
        autoCleanupSessions,
      });
      onAiUpdated(res.status);
      syncAiFormFromStatus(res.status);
      setInfo('تنظیمات ایجنت AGY و مدیریت سشن‌ها ذخیره شد.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setSavingAi(false);
    }
  }

  async function handleResetAiSessions() {
    setResettingSessions(true);
    setErr(null);
    setInfo(null);
    try {
      const res = await studioApi.resetAiSessions();
      onAiUpdated(res.status);
      setInfo(
        `سشن‌های ایجنت ریست شدند (${res.cleanedCount.toLocaleString('fa-IR')} سشن پاکسازی شد).`
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setResettingSessions(false);
    }
  }

  const aiMode = aiStatus?.mode ?? 'api';
  const agyReady = Boolean(aiStatus?.agyInstalled && aiStatus?.agyAuthenticated);
  const agyDotColor = !aiStatus?.agyInstalled
    ? 'bg-rose-400'
    : agyReady
      ? 'bg-emerald-400'
      : 'bg-amber-400';

  return (
    <div className="border-b border-slate-800 bg-slate-900/90 px-4 py-2.5 text-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200">
            <Radio
              className={`h-3.5 w-3.5 ${sseConnected ? 'text-emerald-400' : 'text-amber-400'}`}
            />
            {sseConnected ? 'اتصال زنده (SSE)' : 'در حال اتصال...'}
          </span>

          <span className="rounded-full bg-indigo-950/80 px-3 py-1 text-xs text-indigo-200 border border-indigo-800/60">
            اکانت فعال Flow:{' '}
            <strong className="font-mono">{flowStatus?.activeFlowAccountLabel ?? 'flow-1'}</strong>
          </span>

          <span className="rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-300">
            کردیت باقی‌مانده:{' '}
            <strong>
              {flowStatus?.creditsRemaining !== null && flowStatus?.creditsRemaining !== undefined
                ? flowStatus.creditsRemaining.toLocaleString('fa-IR')
                : 'نامشخص (همگام‌سازی نشده)'}
            </strong>
          </span>

          {flowStatus?.mediaQueuePaused ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-950 px-3 py-1 text-xs font-semibold text-rose-200 border border-rose-700">
              <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
              صف مدیا متوقف است — اکانت گوگل را در مرورگر عوض کنید
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-950/60 px-3 py-1 text-xs text-emerald-200 border border-emerald-800/60">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              {flowStatus?.mode === 'direct-mcp'
                ? 'اتصال مستقیم flow-mcp (مسیر A)'
                : 'حالت دستی/ایجنت (مسیر B)'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Instant AI Engine Toggle: API vs AGY Agent */}
          <div
            className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-950 p-0.5"
            title="انتخاب موتور تولید سناریو و دکوپاژ (تولید صدا همیشه از Gemini API استفاده می‌کند)"
          >
            <button
              type="button"
              disabled={switchingAiMode}
              onClick={() => void handleSwitchAiMode('api')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                aiMode === 'api'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <KeyRound className="h-3 w-3" />
              Gemini API
            </button>
            <button
              type="button"
              disabled={switchingAiMode}
              onClick={() => void handleSwitchAiMode('agy')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                aiMode === 'agy'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Bot className="h-3 w-3" />
              ایجنت AGY
              <span className={`h-1.5 w-1.5 rounded-full ${agyDotColor}`} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleToggleAiConfig()}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition ${
              aiMode === 'agy'
                ? 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40 hover:bg-emerald-500/25'
                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            تنظیمات AGY
          </button>

          <button
            type="button"
            onClick={() => void handleCheckConnection()}
            disabled={checking}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600/25 px-3 py-1.5 text-xs font-semibold text-indigo-200 border border-indigo-500/40 hover:bg-indigo-600/40 disabled:opacity-50 transition"
          >
            <PlugZap className="h-3.5 w-3.5" />
            {checking ? 'در حال بررسی...' : 'بررسی اتصال / باز کردن Flow'}
          </button>

          <button
            type="button"
            onClick={() => void handleToggleConfig()}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition ${
              flowStatus?.mode !== 'direct-mcp'
                ? 'bg-rose-500/20 text-rose-200 border-rose-500/50 hover:bg-rose-500/30'
                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            تنظیمات flow-mcp
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountLabel(flowStatus?.activeFlowAccountLabel ?? 'flow-1');
              setOpenSwitch((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 border border-amber-500/40 hover:bg-amber-500/30 transition"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            اکانت را عوض کردم، ادامه بده
          </button>
        </div>
      </div>

      {(err || info) && (
        <div
          className={`mx-auto mt-2 max-w-7xl rounded-lg px-3 py-1.5 text-xs ${
            err
              ? 'bg-rose-950/70 text-rose-200 border border-rose-800'
              : 'bg-emerald-950/70 text-emerald-200 border border-emerald-800'
          }`}
        >
          {err || info}
        </div>
      )}

      {openSwitch && (
        <form
          onSubmit={handleSwitch}
          className="mx-auto mt-2.5 flex max-w-7xl flex-wrap items-end gap-3 rounded-xl border border-slate-700 bg-slate-950 p-3"
        >
          <div>
            <label className="mb-1 block text-xs text-slate-400">برچسب اکانت جدید</label>
            <input
              type="text"
              value={accountLabel}
              onChange={(e) => setAccountLabel(e.target.value)}
              placeholder="مثلاً flow-2"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">کردیت فعلی (اختیاری)</label>
            <input
              type="number"
              value={creditsInput}
              onChange={(e) => setCreditsInput(e.target.value)}
              placeholder="1000"
              className="w-28 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {busy ? 'در حال ثبت...' : 'تأیید تعویض و ازسرگیری صف'}
          </button>
          <button
            type="button"
            onClick={() => setOpenSwitch(false)}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
          >
            بستن
          </button>
        </form>
      )}

      {openConfig && (
        <form
          onSubmit={handleSaveMcpConfig}
          className="mx-auto mt-2.5 max-w-7xl space-y-3 rounded-xl border border-slate-700 bg-slate-950 p-4"
        >
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-slate-100">
              پیکربندی مسیر اجرای مستقیم <span className="font-mono text-indigo-300">flow-mcp</span>{' '}
              <span className="font-normal text-slate-400">(منبع فعلی: {mcpSource})</span>
            </div>
            <span className="text-[11px] text-slate-400">
              هیچ رمز یا کلید API در اینجا ذخیره نمی‌شود؛ ورود فقط در Chrome انجام می‌شود.
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">دستور اجرا (`command`)</label>
              <input
                type="text"
                dir="ltr"
                value={mcpCommand}
                onChange={(e) => setMcpCommand(e.target.value)}
                placeholder="node"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">آرگومان‌ها (هر خط یک مورد)</label>
              <textarea
                rows={2}
                dir="ltr"
                value={mcpArgsText}
                onChange={(e) => setMcpArgsText(e.target.value)}
                placeholder="C:\Users\Hamed\flow-mcp\dist\index.js"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={savingMcp}
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {savingMcp ? 'در حال ذخیره...' : 'ذخیره دستور اجرا'}
            </button>
            <button
              type="button"
              onClick={() => setOpenConfig(false)}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
            >
              بستن
            </button>
          </div>
        </form>
      )}

      {openAiConfig && (
        <form
          onSubmit={handleSaveAiConfig}
          className="mx-auto mt-2.5 max-w-7xl space-y-4 rounded-xl border border-slate-700 bg-slate-950 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <Terminal className="h-4 w-4 text-emerald-400" />
              <span className="text-xs font-bold text-slate-100">
                تنظیمات اتصال به Antigravity CLI (<span className="font-mono text-emerald-300">agy</span>) و مدیریت سشن‌ها
              </span>
              <span className="rounded-full border border-indigo-700/60 bg-indigo-950/70 px-2.5 py-0.5 text-[11px] text-indigo-200">
                تولید صدا (TTS) همیشه از Gemini API استفاده می‌کند
              </span>
            </div>

            <button
              type="button"
              disabled={checkingAi}
              onClick={() => void handleCheckAiConnection()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-600/35 disabled:opacity-50"
            >
              <PlugZap className="h-3.5 w-3.5" />
              {checkingAi ? 'در حال بررسی...' : 'بررسی اتصال agy'}
            </button>
          </div>

          {/* CLI Binary & Auth Status */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-slate-400">
                وضعیت CLI:{' '}
                <strong className={aiStatus?.agyInstalled ? 'text-emerald-300' : 'text-rose-300'}>
                  {aiStatus?.agyInstalled ? 'نصب‌شده' : 'یافت نشد'}
                </strong>
              </span>
              {aiStatus?.agyResolvedPath && (
                <span className="font-mono text-[11px] text-slate-400" dir="ltr">
                  {aiStatus.agyResolvedPath}
                </span>
              )}
              <span className="text-slate-400">
                ورود به اکانت:{' '}
                <strong
                  className={
                    aiStatus?.agyAuthenticated === true
                      ? 'text-emerald-300'
                      : aiStatus?.agyAuthenticated === false
                        ? 'text-rose-300'
                        : 'text-amber-300'
                  }
                >
                  {aiStatus?.agyAuthenticated === true
                    ? 'متصل'
                    : aiStatus?.agyAuthenticated === false
                      ? 'نیاز به ورود (agy login)'
                      : 'بررسی نشده'}
                </strong>
              </span>
            </div>
            {aiStatus?.agyStatusMessage && (
              <span className="text-[11px] text-slate-400">{aiStatus.agyStatusMessage}</span>
            )}
          </div>

          {/* Session Isolation & Token Control */}
          <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-200">
                مدیریت سشن‌ها (جلوگیری از توکن‌سوزی و انباشت کانتکست)
              </span>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                <span>
                  اجراها: <strong className="text-slate-100">{aiStatus?.sessions.totalRuns ?? 0}</strong>
                </span>
                <span>
                  سشن فعال:{' '}
                  <strong className="text-indigo-300">
                    {aiStatus?.sessions.activeEpisodeSessions ?? 0}
                  </strong>
                </span>
                <span>
                  پاکسازی‌شده:{' '}
                  <strong className="text-emerald-300">
                    {aiStatus?.sessions.cleanedConversations ?? 0}
                  </strong>
                </span>
                {aiStatus?.sessions.lastRunTokens !== null &&
                  aiStatus?.sessions.lastRunTokens !== undefined && (
                    <span>
                      توکن آخرین اجرا:{' '}
                      <strong className="text-amber-300">
                        {aiStatus.sessions.lastRunTokens.toLocaleString('fa-IR')}
                      </strong>
                    </span>
                  )}
                <button
                  type="button"
                  disabled={resettingSessions}
                  onClick={() => void handleResetAiSessions()}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/30 disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  {resettingSessions ? 'در حال پاکسازی...' : 'پاکسازی و ریست سشن‌ها'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs">
                <input
                  type="radio"
                  name="sessionStrategy"
                  checked={sessionStrategy === 'fresh'}
                  onChange={() => setSessionStrategy('fresh')}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-emerald-300">
                    سشن مستقل در هر درخواست (پیشنهادی)
                  </strong>
                  <span className="text-[11px] text-slate-400">
                    هر اجرا در یک سشن تازه و خالی؛ کمترین مصرف توکن.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs">
                <input
                  type="radio"
                  name="sessionStrategy"
                  checked={sessionStrategy === 'per-episode'}
                  onChange={() => setSessionStrategy('per-episode')}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-indigo-300">سشن جدا برای هر قسمت</strong>
                  <span className="text-[11px] text-slate-400">
                    فقط اصلاح همان قسمت تا سقف نوبت مجاز ادامه می‌یابد، سپس سشن چرخش می‌کند.
                  </span>
                </span>
              </label>

              <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300">سقف نوبت هر سشن</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    disabled={sessionStrategy !== 'per-episode'}
                    value={maxTurnsPerSession}
                    onChange={(e) => setMaxTurnsPerSession(Number(e.target.value) || 3)}
                    className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-center text-xs text-slate-100 disabled:opacity-40"
                  />
                </div>
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={autoCleanupSessions}
                    onChange={(e) => setAutoCleanupSessions(e.target.checked)}
                  />
                  پاکسازی خودکار سشن‌های موقت پس از اتمام
                </label>
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={useAgyForAlign}
                    onChange={(e) => setUseAgyForAlign(e.target.checked)}
                  />
                  استفاده از agy برای هم‌ترازی صدا (Align)
                </label>
              </div>
            </div>
          </div>

          {/* CLI Execution Parameters */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs text-slate-400">مسیر اجرای agy</label>
              <input
                type="text"
                dir="ltr"
                value={agyBinaryPath}
                onChange={(e) => setAgyBinaryPath(e.target.value)}
                placeholder="agy"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">مدل اختیاری (--model)</label>
              <input
                type="text"
                dir="ltr"
                value={agyModel}
                onChange={(e) => setAgyModel(e.target.value)}
                placeholder="پیش‌فرض اکانت"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">سطح استدلال (--effort)</label>
              <select
                value={agyEffort}
                onChange={(e) => setAgyEffort(e.target.value as AgyEffort)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
              >
                <option value="">پیش‌فرض</option>
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
                <option value="xhigh">xhigh</option>
                <option value="max">max</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">حداکثر زمان (ثانیه)</label>
              <input
                type="number"
                min={30}
                max={900}
                value={agyTimeoutSec}
                onChange={(e) => setAgyTimeoutSec(Number(e.target.value) || 300)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={savingAi}
              className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {savingAi ? 'در حال ذخیره...' : 'ذخیره تنظیمات AGY'}
            </button>
            <button
              type="button"
              onClick={() => setOpenAiConfig(false)}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
            >
              بستن
            </button>
          </div>
        </form>
      )}

      <GoogleDriveSettingsPanel />
    </div>
  );
};
