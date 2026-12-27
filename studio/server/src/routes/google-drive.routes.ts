import { Router } from 'express';
import { z } from 'zod';
import { StudioRuntime } from '../runtime.js';
import { asyncRoute, getParamString } from './helpers.js';

function resolveRedirectUri(getPort: () => number): string {
  return `http://localhost:${getPort()}/api/google-drive/callback`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Unauthenticated OAuth2 callback route (protected by cryptographic one-time `state` nonce).
 * Mounted before Bearer auth middleware so Google's browser redirect succeeds.
 */
export function createGoogleDriveCallbackRouter(runtime: StudioRuntime): Router {
  const router = Router();

  router.get('/google-drive/callback', async (req, res) => {
    const errParam = typeof req.query.error === 'string' ? req.query.error : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    const renderHtml = (ok: boolean, message: string) => {
      const payload = JSON.stringify({ type: 'gdrive-oauth-done', ok, message });
      return `<!doctype html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8" /><title>اتصال Google Drive</title>
<style>
  body { font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; display: grid; place-items: center; min-height: 100vh; margin: 0; }
  .card { max-width: 420px; background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 24px; text-align: center; }
  h1 { font-size: 18px; margin: 0 0 10px; color: ${ok ? '#4ade80' : '#fb7185'}; }
  p { font-size: 13px; color: #cbd5e1; line-height: 1.7; margin: 0 0 16px; }
  button { background: #4f46e5; color: #fff; border: 0; border-radius: 10px; padding: 8px 18px; font-weight: 600; cursor: pointer; }
</style></head>
<body>
  <div class="card">
    <h1>${ok ? 'اتصال به Google Drive برقرار شد' : 'خطا در اتصال به Google Drive'}</h1>
    <p>${escapeHtml(message)}</p>
    <button onclick="window.close()">بستن پنجره</button>
  </div>
  <script>
    try { if (window.opener) window.opener.postMessage(${payload}, '*'); } catch (e) {}
    ${ok ? 'setTimeout(() => window.close(), 1200);' : ''}
  </script>
</body>
</html>`;
    };

    if (errParam) {
      res.status(400).type('html').send(renderHtml(false, `دسترسی توسط کاربر لغو شد: ${errParam}`));
      return;
    }
    if (!code || !state) {
      res.status(400).type('html').send(renderHtml(false, 'پارامترهای code یا state ناقص هستند.'));
      return;
    }

    try {
      const status = await runtime.googleDrive.handleOAuthCallback(code, state);
      res
        .status(200)
        .type('html')
        .send(
          renderHtml(
            true,
            status.accountEmail
              ? `حساب ${status.accountEmail} با موفقیت متصل شد. می‌توانید به استودیو برگردید.`
              : 'حساب Google Drive با موفقیت متصل شد.'
          )
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(400).type('html').send(renderHtml(false, msg));
    }
  });

  return router;
}

export function createGoogleDriveRouter(
  runtime: StudioRuntime,
  getPort: () => number
): Router {
  const router = Router();

  router.get(
    '/google-drive/status',
    asyncRoute((_req, res) => {
      res.json({
        ...runtime.googleDrive.getStatus(),
        redirectUri: resolveRedirectUri(getPort),
      });
    })
  );

  router.put(
    '/google-drive/config',
    asyncRoute((req, res) => {
      const body = z
        .object({
          clientId: z.string().optional(),
          clientSecret: z.string().optional(),
          folderId: z.string().optional(),
        })
        .parse(req.body ?? {});
      const status = runtime.googleDrive.saveConfig(body);
      res.json({
        ...status,
        redirectUri: resolveRedirectUri(getPort),
      });
    })
  );

  router.post(
    '/google-drive/auth-url',
    asyncRoute((_req, res) => {
      const result = runtime.googleDrive.createAuthUrl(resolveRedirectUri(getPort));
      res.json(result);
    })
  );

  router.post(
    '/google-drive/disconnect',
    asyncRoute((_req, res) => {
      const status = runtime.googleDrive.disconnect();
      res.json({
        ...status,
        redirectUri: resolveRedirectUri(getPort),
      });
    })
  );

  router.get(
    '/episodes/:id/google-drive',
    asyncRoute((req, res) => {
      const id = getParamString(req.params.id);
      const upload = runtime.googleDrive.getEpisodeUpload(id);
      res.json({ upload });
    })
  );

  router.post(
    '/episodes/:id/google-drive/upload',
    asyncRoute(async (req, res) => {
      const id = getParamString(req.params.id);
      const upload = await runtime.googleDrive.uploadEpisode(runtime.ctx, id);
      res.json({ upload });
    })
  );

  return router;
}
