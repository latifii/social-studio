import fs from 'node:fs';
import path from 'node:path';

export interface StudioSessionInfo {
  port: number;
  token: string;
}

export class StudioHttpClient {
  private readonly sessionFilePath: string;

  constructor(dataDirOverride?: string) {
    const repoRoot = path.resolve(import.meta.dirname, '../../..');
    const dataDir = dataDirOverride
      ? path.resolve(dataDirOverride)
      : path.resolve(repoRoot, process.env.DATA_DIR || 'data');
    this.sessionFilePath = path.join(dataDir, '.runtime', 'session.json');
  }

  private readSession(): StudioSessionInfo {
    if (!fs.existsSync(this.sessionFilePath)) {
      throw new Error(
        `سرور استودیو اجرا نیست (فایل نشست در ${this.sessionFilePath} پیدا نشد). ابتدا سرور استودیو را با pnpm.cmd dev یا pnpm.cmd server:dev روشن کنید.`
      );
    }
    const parsed = JSON.parse(fs.readFileSync(this.sessionFilePath, 'utf8')) as {
      port?: number;
      token?: string;
    };
    if (!parsed.port || !parsed.token) {
      throw new Error('فایل نشست استودیو ناقص است. سرور استودیو را ری‌استارت کنید.');
    }
    return { port: parsed.port, token: parsed.token };
  }

  public async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    apiPath: string,
    body?: unknown
  ): Promise<T> {
    const session = this.readSession();
    const url = `http://127.0.0.1:${session.port}${apiPath}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${session.token}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`ارتباط با سرور استودیو در ${url} برقرار نشد: ${msg}`);
    }

    const text = await res.text();
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      const errMsg = typeof data.error === 'string' ? data.error : `HTTP ${res.status}`;
      throw new Error(errMsg);
    }
    return data as T;
  }
}
