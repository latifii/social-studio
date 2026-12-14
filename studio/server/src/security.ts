import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

export interface RuntimeSession {
  port: number;
  token: string;
  mediaNonce: string;
  startedAt: string;
  pid: number;
}

export function createRuntimeSession(port = 0): RuntimeSession {
  return {
    port,
    token: crypto.randomBytes(32).toString('hex'),
    mediaNonce: crypto.randomBytes(24).toString('hex'),
    startedAt: new Date().toISOString(),
    pid: process.pid,
  };
}

export function getSessionFilePath(dataDir: string): string {
  return path.join(path.resolve(dataDir), '.runtime', 'session.json');
}

export function writeSessionFile(dataDir: string, session: RuntimeSession): string {
  const filePath = getSessionFilePath(dataDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(session, null, 2), 'utf8');
  return filePath;
}

export function removeSessionFile(dataDir: string, pid: number): void {
  const filePath = getSessionFilePath(dataDir);
  if (!fs.existsSync(filePath)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { pid?: number };
    if (parsed.pid === pid) {
      fs.rmSync(filePath, { force: true });
    }
  } catch {
    // ignore corrupt/missing session file on shutdown
  }
}

export function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Rejects DNS rebinding attempts by strictly enforcing loopback Host headers.
 */
export function createHostCheckMiddleware(getAllowedHosts: () => string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const host = (req.headers.host ?? '').toLowerCase();
    const allowed = getAllowedHosts().map((h) => h.toLowerCase());
    if (!host || !allowed.includes(host)) {
      res.status(403).json({ error: `Forbidden Host header: "${host}"` });
      return;
    }
    next();
  };
}

/**
 * Rejects foreign Origins and never emits `Access-Control-Allow-Origin: *`.
 */
export function createOriginCheckMiddleware(getAllowedOrigins: () => string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin) {
      const allowed = getAllowedOrigins();
      if (!allowed.includes(origin)) {
        res.status(403).json({ error: `Forbidden Origin: "${origin}"` });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

/**
 * Enforces Startup Bearer Token on all protected API endpoints.
 */
export function createBearerAuthMiddleware(token: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing or invalid Authorization Bearer token' });
      return;
    }
    const provided = auth.slice('Bearer '.length).trim();
    if (!safeEqualStrings(provided, token)) {
      res.status(401).json({ error: 'Invalid Bearer token' });
      return;
    }
    next();
  };
}

export function getAllowedMediaImportDirs(dataDir: string): string[] {
  const dirs = [
    path.resolve(dataDir, 'inbox'),
    path.resolve(os.homedir(), 'flow-mcp-out'),
    path.resolve(os.homedir(), 'flow-output'),
    path.resolve(os.homedir(), 'Downloads'),
    path.resolve(os.homedir(), '.flow-mcp'),
  ];
  if (process.env.FLOW_DOWNLOAD_DIR?.trim()) {
    dirs.unshift(path.resolve(process.env.FLOW_DOWNLOAD_DIR.trim()));
  }
  if (process.env.ALLOWED_MEDIA_IMPORT_DIRS?.trim()) {
    for (const entry of process.env.ALLOWED_MEDIA_IMPORT_DIRS.split(path.delimiter)) {
      if (entry.trim()) dirs.push(path.resolve(entry.trim()));
    }
  }
  return dirs;
}

/**
 * Validates that a file imported via register_media resides strictly inside an allowed directory
 * and does not escape via path traversal or symlinks.
 */
export function assertAllowedMediaImportPath(filePath: string, allowedDirs: string[]): string {
  if (!filePath || typeof filePath !== 'string') {
    throw new Error('filePath is required');
  }
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Media file does not exist: ${resolved}`);
  }
  const realFile = fs.realpathSync(resolved);
  const stat = fs.statSync(realFile);
  if (!stat.isFile()) {
    throw new Error(`Media path is not a regular file: ${realFile}`);
  }

  for (const dir of allowedDirs) {
    if (!fs.existsSync(dir)) continue;
    const realDir = fs.realpathSync(dir);
    const rel = path.relative(realDir, realFile);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      return realFile;
    }
  }

  const err = new Error(
    `Forbidden media import path "${realFile}". Allowed roots: ${allowedDirs.join(', ')}`
  ) as Error & { statusCode?: number };
  err.statusCode = 403;
  throw err;
}
