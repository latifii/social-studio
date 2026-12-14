import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { RuntimeSession, safeEqualStrings } from '../security.js';
import { getParamString } from './helpers.js';

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * Serves files from `dataDir` only when the per-run `mediaNonce` matches,
 * with strict Path Traversal protection and full HTTP Range support for Remotion Player.
 */
export function createStorageRouter(dataDir: string, session: RuntimeSession): Router {
  const router = Router();
  const rootDir = path.resolve(dataDir);

  router.get('/storage/:nonce/*splat', (req, res) => {
    const nonce = getParamString(req.params.nonce);
    if (!safeEqualStrings(nonce, session.mediaNonce)) {
      res.status(403).json({ error: 'Invalid media nonce' });
      return;
    }

    const rawSplat = (req.params as Record<string, string | string[] | undefined>).splat;
    const joined = Array.isArray(rawSplat) ? rawSplat.join('/') : rawSplat ?? '';
    const relKey = decodeURIComponent(joined).replace(/\\/g, '/').replace(/^\/+/, '');
    if (!relKey || relKey.includes('..')) {
      res.status(400).json({ error: 'Invalid storage key' });
      return;
    }

    const targetPath = path.resolve(rootDir, relKey);
    const relative = path.relative(rootDir, targetPath);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      res.status(403).json({ error: 'Path traversal rejected' });
      return;
    }

    if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
      res.status(404).json({ error: 'File not found' });
      return;
    }

    const stat = fs.statSync(targetPath);
    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    if (req.query.download === '1') {
      const dlName = path.basename(targetPath);
      res.setHeader('Content-Disposition', `attachment; filename="${dlName}"`);
    }

    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
      const start = startStr ? Number(startStr) : 0;
      const end = endStr ? Math.min(stat.size - 1, Number(endStr)) : stat.size - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
        res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(targetPath, { start, end }).pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(targetPath).pipe(res);
  });

  return router;
}
