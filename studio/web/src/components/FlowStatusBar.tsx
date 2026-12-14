import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  PlugZap,
  Radio,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { FlowStatus, studioApi } from '../api/client';

export const FlowStatusBar: React.FC<{
  flowStatus: FlowStatus | null;
  sseConnected: boolean;
  onUpdated: (next: FlowStatus) => void;
}> = ({ flowStatus, sseConnected, onUpdated }) => {
  const [openSwitch, setOpenSwitch] = useState(false);
  const [openConfig, setOpenConfig] = useState(false);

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
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">کردیت فعلی (اختیاری)</label>
            <input
              type="number"
              value={creditsInput}
              onChange={(e) => setCreditsInput(e.target.value)}
              placeholder="1000"
              className="w-28 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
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
            <div className="text-xs font-bold text-white">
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
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white"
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
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white"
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
    </div>
  );
};
