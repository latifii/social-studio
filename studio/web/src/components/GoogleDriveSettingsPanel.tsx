import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Copy, ExternalLink, LogOut, Settings } from 'lucide-react';
import { GoogleDriveStatus, studioApi } from '../api/client';

export const GoogleDriveSettingsPanel: React.FC = () => {
  const [status, setStatus] = useState<GoogleDriveStatus | null>(null);
  const [openConfig, setOpenConfig] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [folderId, setFolderId] = useState('');
  const [saving, setSaving] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function refreshStatus() {
    try {
      const st = await studioApi.getGoogleDriveStatus();
      setStatus(st);
      setFolderId(st.folderId || '');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    void refreshStatus();
  }, []);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.data && typeof ev.data === 'object' && ev.data.type === 'gdrive-oauth-done') {
        setConnecting(false);
        if (ev.data.ok) {
          setErr(null);
          setMsg(ev.data.message || 'اتصال به Google Drive با موفقیت انجام شد.');
        } else {
          setErr(ev.data.message || 'اتصال به Google Drive ناموفق بود.');
        }
        void refreshStatus();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      const next = await studioApi.saveGoogleDriveConfig({
        ...(clientId.trim() ? { clientId: clientId.trim() } : {}),
        ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
        folderId: folderId.trim(),
      });
      setStatus(next);
      setClientSecret('');
      setMsg('تنظیمات Google Drive ذخیره شد.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setSaving(false);
    }
  }

  async function handleConnect() {
    setConnecting(true);
    setErr(null);
    setMsg(null);
    try {
      const { authUrl } = await studioApi.getGoogleDriveAuthUrl();
      const popup = window.open(authUrl, 'studio-gdrive-oauth', 'width=540,height=680');
      if (!popup) {
        window.open(authUrl, '_blank', 'noopener');
      }
      setMsg('پنجرهٔ ورود گوگل باز شد. پس از تأیید دسترسی، وضعیت به‌صورت خودکار به‌روزرسانی می‌شود.');
    } catch (e2) {
      setConnecting(false);
      setErr(e2 instanceof Error ? e2.message : String(e2));
    }
  }

  async function handleDisconnect() {
    setDisconnecting(true);
    setErr(null);
    setMsg(null);
    try {
      const next = await studioApi.disconnectGoogleDrive();
      setStatus(next);
      setMsg('اتصال Google Drive قطع شد.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setDisconnecting(false);
    }
  }

  async function handleCopyRedirectUri() {
    if (!status?.redirectUri) return;
    try {
      await navigator.clipboard.writeText(status.redirectUri);
      setMsg('آدرس Redirect URI در کلیپ‌بورد کپی شد.');
    } catch {
      setErr('کپی خودکار انجام نشد؛ آدرس را دستی کپی کنید.');
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cloud className="h-4 w-4 text-sky-400" />
          <span className="text-sm font-bold text-slate-100">اتصال به Google Drive</span>
          {status?.connected ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700 bg-emerald-950 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              متصل ({status.accountEmail || 'Google'})
            </span>
          ) : (
            <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-400">
              متصل نیست
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOpenConfig((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <Settings className="h-3.5 w-3.5" />
            تنظیمات OAuth2
          </button>
          {status?.connected ? (
            <button
              type="button"
              disabled={disconnecting}
              onClick={() => void handleDisconnect()}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-800 bg-rose-950/60 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-900/60 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              قطع اتصال
            </button>
          ) : (
            <button
              type="button"
              disabled={connecting || !status?.configured}
              onClick={() => void handleConnect()}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {connecting ? 'منتظر ورود گوگل...' : 'ورود با اکانت گوگل'}
            </button>
          )}
        </div>
      </div>

      {!status?.configured && (
        <p className="text-xs text-slate-400">
          برای فعال‌سازی آپلود ریلزها به Google Drive، روی «تنظیمات OAuth2» کلیک کنید و Client ID و Client Secret پروژهٔ Google Cloud خود را وارد کنید.
        </p>
      )}

      {msg && (
        <div className="rounded-lg border border-emerald-800 bg-emerald-950/50 px-3 py-2 text-xs text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-rose-800 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
          {err}
        </div>
      )}

      {openConfig && (
        <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-3 border-t border-slate-800 pt-3">
          {status?.redirectUri && (
            <div className="rounded-lg border border-slate-800 bg-slate-900 p-2.5 text-xs">
              <div className="mb-1 flex items-center justify-between text-slate-400">
                <span>Authorized Redirect URI (در Google Cloud Console ثبت کنید):</span>
                <button
                  type="button"
                  onClick={() => void handleCopyRedirectUri()}
                  className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                >
                  <Copy className="h-3 w-3" />
                  کپی
                </button>
              </div>
              <div dir="ltr" className="font-mono text-[11px] text-slate-200 select-all">
                {status.redirectUri}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                OAuth Client ID {status?.clientIdMasked ? `(${status.clientIdMasked})` : ''}
              </label>
              <input
                type="text"
                dir="ltr"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={status?.clientIdMasked || 'xxxx.apps.googleusercontent.com'}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                OAuth Client Secret {status?.hasClientSecret ? '(ذخیره شده)' : ''}
              </label>
              <input
                type="password"
                dir="ltr"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={status?.hasClientSecret ? '•••••••• (برای تغییر وارد کنید)' : 'GOCSPX-...'}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-400">
              شناسهٔ پوشهٔ مقصد در Google Drive (اختیاری — در صورت خالی بودن پوشه «Create Social Studio» ساخته می‌شود)
            </label>
            <input
              type="text"
              dir="ltr"
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              placeholder="مثال: 1AbCdEfGhIjKlMnOpQrStUvWxYz"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره تنظیمات Google Drive'}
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
