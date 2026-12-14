import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.json': 'application/json',
};

export interface EphemeralAssetServer {
  baseUrl: string;
  toAssetUrl(storageKey: string): string;
  close(): Promise<void>;
}

/**
 * Starts a loopback-only HTTP static server with a per-run random nonce
 * so Remotion's Chromium instance can read media inside `dataDir` via HTTP Range requests.
 */
export async function startEphemeralAssetServer(dataDir: string): Promise<EphemeralAssetServer> {
  const rootDir = path.resolve(dataDir);
  const nonce = crypto.randomBytes(16).toString('hex');
  const prefix = `/assets/${nonce}/`;

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!reqUrl.pathname.startsWith(prefix)) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }

    const relKey = decodeURIComponent(reqUrl.pathname.slice(prefix.length)).replace(/^\/+/, '');
    if (!relKey || relKey.includes('..')) {
      res.statusCode = 400;
      res.end('Bad key');
      return;
    }

    const targetPath = path.resolve(rootDir, relKey);
    const relative = path.relative(rootDir, targetPath);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }

    const stat = fs.statSync(targetPath);
    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');

    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
      const start = startStr ? Number(startStr) : 0;
      const end = endStr ? Math.min(stat.size - 1, Number(endStr)) : stat.size - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${stat.size}`);
        res.end();
        return;
      }
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(targetPath, { start, end }).pipe(res);
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(targetPath).pipe(res);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral asset server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}${prefix}`;

  return {
    baseUrl,
    toAssetUrl(storageKey: string) {
      if (/^https?:\/\//i.test(storageKey)) return storageKey;
      return `${baseUrl}${storageKey.replace(/\\/g, '/').replace(/^\/+/, '')}`;
    },
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
