import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface StoredFileMeta {
  storageKey: string;
  sha256: string;
  sizeBytes: number;
}

export interface StorageAdapter {
  resolveKey(storageKey: string): string;
  putBuffer(storageKey: string, data: Buffer): Promise<StoredFileMeta>;
  putText(storageKey: string, content: string): Promise<StoredFileMeta>;
  copyFromPath(storageKey: string, sourceAbsPath: string): Promise<StoredFileMeta>;
  readBuffer(storageKey: string): Promise<Buffer>;
  exists(storageKey: string): boolean;
  stat(storageKey: string): Promise<StoredFileMeta>;
  delete(storageKey: string): Promise<void>;
}

const VALID_KEY_RE = /^[a-zA-Z0-9._/-]+$/;

export function assertValidStorageKey(storageKey: string): string {
  const normalized = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || !VALID_KEY_RE.test(normalized)) {
    throw new Error(
      `Invalid storage key "${storageKey}": only ASCII letters, digits, ".", "_", "-", "/" are allowed`
    );
  }
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    throw new Error(`Invalid storage key "${storageKey}": empty or traversal segments forbidden`);
  }
  return normalized;
}

export class LocalDiskStorageAdapter implements StorageAdapter {
  public readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  public resolveKey(storageKey: string): string {
    const cleanKey = assertValidStorageKey(storageKey);
    const resolved = path.resolve(this.rootDir, cleanKey);
    const rel = path.relative(this.rootDir, resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Path traversal rejected for key "${storageKey}"`);
    }
    return resolved;
  }

  public async putBuffer(storageKey: string, data: Buffer): Promise<StoredFileMeta> {
    const target = this.resolveKey(storageKey);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, data);
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    return {
      storageKey: assertValidStorageKey(storageKey),
      sha256,
      sizeBytes: data.length,
    };
  }

  public async putText(storageKey: string, content: string): Promise<StoredFileMeta> {
    return this.putBuffer(storageKey, Buffer.from(content, 'utf8'));
  }

  public async copyFromPath(storageKey: string, sourceAbsPath: string): Promise<StoredFileMeta> {
    const data = await fs.promises.readFile(sourceAbsPath);
    return this.putBuffer(storageKey, data);
  }

  public async readBuffer(storageKey: string): Promise<Buffer> {
    const target = this.resolveKey(storageKey);
    return fs.promises.readFile(target);
  }

  public exists(storageKey: string): boolean {
    try {
      const target = this.resolveKey(storageKey);
      return fs.existsSync(target);
    } catch {
      return false;
    }
  }

  public async stat(storageKey: string): Promise<StoredFileMeta> {
    const target = this.resolveKey(storageKey);
    const buf = await fs.promises.readFile(target);
    return {
      storageKey: assertValidStorageKey(storageKey),
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      sizeBytes: buf.length,
    };
  }

  public async delete(storageKey: string): Promise<void> {
    const target = this.resolveKey(storageKey);
    await fs.promises.rm(target, { force: true });
  }
}
