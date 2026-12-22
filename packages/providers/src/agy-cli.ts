import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgySessionStrategy } from '@studio/schema';

export interface AgyTokenUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
}

export interface AgyRunResult {
  text: string;
  structuredOutput?: unknown;
  conversationId: string;
  durationSeconds?: number;
  numTurns?: number;
  usage?: AgyTokenUsage;
}

export interface AgyCliStatus {
  installed: boolean;
  resolvedPath: string | null;
  authenticated: boolean;
  message: string;
}

export interface AgyCliClientOptions {
  binaryPath?: string;
  commandPrefixArgs?: string[];
  model?: string;
  effort?: string;
  timeoutSec?: number;
}

export interface AgyRunPromptParams {
  prompt: string;
  jsonSchema?: Record<string, unknown>;
  addDirs?: string[];
  conversationId?: string;
  timeoutSec?: number;
  model?: string;
  effort?: string;
}

export interface AgySessionManagerConfig {
  sessionStrategy: AgySessionStrategy;
  maxTurnsPerSession: number;
  autoCleanupSessions: boolean;
}

export interface AgySessionStats {
  strategy: AgySessionStrategy;
  activeEpisodeSessions: number;
  totalRuns: number;
  cleanedConversations: number;
  lastRunTokens: number | null;
  lastRunDurationSec: number | null;
}

function isExistingFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolves the Antigravity CLI (`agy`) binary from an explicit path, PATH,
 * or the standard Windows LocalAppData install location.
 */
export function resolveAgyBinary(configuredPath = 'agy'): {
  found: boolean;
  resolvedPath: string | null;
} {
  const candidate = configuredPath.trim() || 'agy';

  if (path.isAbsolute(candidate) || candidate.includes('/') || candidate.includes('\\')) {
    const resolved = path.resolve(candidate);
    return isExistingFile(resolved)
      ? { found: true, resolvedPath: resolved }
      : { found: false, resolvedPath: null };
  }

  const pathEnv = process.env.PATH || '';
  const pathDirs = pathEnv.split(path.delimiter).filter(Boolean);
  const isWin = process.platform === 'win32';
  const hasExt = path.extname(candidate).length > 0;
  const exts = isWin && !hasExt ? ['.exe', '.cmd', '.bat', ''] : [''];

  for (const dir of pathDirs) {
    for (const ext of exts) {
      const fullPath = path.join(dir, `${candidate}${ext}`);
      if (isExistingFile(fullPath)) {
        return { found: true, resolvedPath: fullPath };
      }
    }
  }

  if (isWin && candidate.toLowerCase().replace(/\.exe$/i, '') === 'agy') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const defaultWinPath = path.join(localAppData, 'agy', 'bin', 'agy.exe');
    if (isExistingFile(defaultWinPath)) {
      return { found: true, resolvedPath: defaultWinPath };
    }
  }

  return { found: false, resolvedPath: null };
}

function runSimpleCommand(params: {
  command: string;
  args: string[];
  timeoutMs: number;
  cwd?: string;
}): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn(params.command, params.args, {
      cwd: params.cwd,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, params.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

function parseUsage(raw: unknown): AgyTokenUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, unknown>;
  return {
    inputTokens: Number(u.input_tokens) || 0,
    outputTokens: Number(u.output_tokens) || 0,
    thinkingTokens: Number(u.thinking_tokens) || 0,
    cacheReadTokens: Number(u.cache_read_tokens) || 0,
    totalTokens: Number(u.total_tokens) || 0,
  };
}

function addAuthGuidanceIfNeeded(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes('sign in') ||
    lower.includes('authentication') ||
    lower.includes('not authenticated') ||
    lower.includes('unauthorized') ||
    lower.includes('agy login')
  ) {
    return `${message}\nراهنما: ابتدا یک بار در ترمینال دستور agy login را اجرا کرده و وارد اکانت شوید.`;
  }
  return message;
}

export class AgyCliClient {
  private binaryPath: string;
  private commandPrefixArgs: string[];
  private model: string;
  private effort: string;
  private timeoutSec: number;

  constructor(options: AgyCliClientOptions = {}) {
    this.binaryPath = options.binaryPath?.trim() || 'agy';
    this.commandPrefixArgs = options.commandPrefixArgs ? [...options.commandPrefixArgs] : [];
    this.model = options.model?.trim() || '';
    this.effort = options.effort?.trim() || '';
    this.timeoutSec = options.timeoutSec ?? 300;
  }

  public updateOptions(options: AgyCliClientOptions): void {
    if (options.binaryPath !== undefined) {
      this.binaryPath = options.binaryPath.trim() || 'agy';
    }
    if (options.commandPrefixArgs !== undefined) {
      this.commandPrefixArgs = [...options.commandPrefixArgs];
    }
    if (options.model !== undefined) {
      this.model = options.model.trim();
    }
    if (options.effort !== undefined) {
      this.effort = options.effort.trim();
    }
    if (options.timeoutSec !== undefined) {
      this.timeoutSec = options.timeoutSec;
    }
  }

  public getBinaryPath(): string {
    return this.binaryPath;
  }

  public async checkStatus(): Promise<AgyCliStatus> {
    const resolved = resolveAgyBinary(this.binaryPath);
    if (!resolved.found || !resolved.resolvedPath) {
      return {
        installed: false,
        resolvedPath: null,
        authenticated: false,
        message: 'فایل اجرایی agy یافت نشد. Antigravity CLI را نصب کنید یا مسیر آن را تنظیم کنید.',
      };
    }

    try {
      const res = await runSimpleCommand({
        command: resolved.resolvedPath,
        args: [...this.commandPrefixArgs, 'login', '--status'],
        timeoutMs: 12_000,
      });

      if (res.timedOut) {
        return {
          installed: true,
          resolvedPath: resolved.resolvedPath,
          authenticated: false,
          message: 'بررسی وضعیت ورود agy با وقفه زمانی (timeout) مواجه شد.',
        };
      }

      if (res.code === 0) {
        return {
          installed: true,
          resolvedPath: resolved.resolvedPath,
          authenticated: true,
          message: res.stdout.trim() || 'Antigravity CLI آماده و متصل است.',
        };
      }

      return {
        installed: true,
        resolvedPath: resolved.resolvedPath,
        authenticated: false,
        message:
          'ابتدا یک بار در ترمینال دستور agy login را اجرا کرده و وارد اکانت شوید.',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        installed: true,
        resolvedPath: resolved.resolvedPath,
        authenticated: false,
        message: `خطا در بررسی وضعیت agy: ${msg}`,
      };
    }
  }

  public async runPrompt(params: AgyRunPromptParams): Promise<AgyRunResult> {
    const resolved = resolveAgyBinary(this.binaryPath);
    if (!resolved.found || !resolved.resolvedPath) {
      throw new Error(
        'فایل اجرایی agy یافت نشد. Antigravity CLI را نصب کنید یا مسیر آن را تنظیم کنید.'
      );
    }

    const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-agy-run-'));
    try {
      let schemaPath: string | undefined;
      if (params.jsonSchema) {
        schemaPath = path.join(runDir, 'schema.json');
        fs.writeFileSync(schemaPath, JSON.stringify(params.jsonSchema), 'utf8');
      }

      const timeoutSec = params.timeoutSec ?? this.timeoutSec;
      const model = (params.model ?? this.model).trim();
      const effort = (params.effort ?? this.effort).trim();
      const uniqueAddDirs = [...new Set((params.addDirs ?? []).map((d) => path.resolve(d)))];

      const args: string[] = [
        ...this.commandPrefixArgs,
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--disable-slash-commands',
        '--mode',
        'auto',
        '--print-timeout',
        `${timeoutSec}s`,
        ...(model ? ['--model', model] : []),
        ...(effort ? ['--effort', effort] : []),
        ...(params.conversationId ? ['--conversation', params.conversationId] : []),
        ...(schemaPath ? ['--json-schema', schemaPath] : []),
        ...uniqueAddDirs.flatMap((d) => ['--add-dir', d]),
      ];

      return await new Promise<AgyRunResult>((resolve, reject) => {
        const child = spawn(resolved.resolvedPath!, args, {
          cwd: runDir,
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });

        let stdoutBuf = '';
        let stderrBuf = '';
        let timedOut = false;
        let conversationId = params.conversationId ?? '';
        let terminalResult: Record<string, unknown> | null = null;
        const textDeltas: string[] = [];

        const timer = setTimeout(() => {
          timedOut = true;
          child.kill();
        }, (timeoutSec + 15) * 1000);

        const processLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          try {
            const ev = JSON.parse(trimmed) as Record<string, unknown>;
            if (ev.event === 'init') {
              if (typeof ev.conversation_id === 'string' && ev.conversation_id) {
                conversationId = ev.conversation_id;
              }
            } else if (ev.event === 'step_update') {
              const su = ev.step_update as Record<string, unknown> | undefined;
              if (su) {
                if (!conversationId && typeof su.conversation_id === 'string') {
                  conversationId = su.conversation_id;
                }
                if (typeof su.text_delta === 'string') {
                  textDeltas.push(su.text_delta);
                }
              }
            } else if (ev.event === 'result') {
              const resObj = (ev.result as Record<string, unknown> | undefined) ?? ev;
              terminalResult = resObj;
              if (typeof resObj.conversation_id === 'string' && resObj.conversation_id) {
                conversationId = resObj.conversation_id;
              }
            }
          } catch {
            // Ignore non-JSON diagnostic lines on stdout
          }
        };

        child.stdout.on('data', (chunk: Buffer) => {
          stdoutBuf += chunk.toString('utf8');
          const lines = stdoutBuf.split(/\r?\n/);
          stdoutBuf = lines.pop() ?? '';
          for (const line of lines) {
            processLine(line);
          }
        });

        child.stderr.on('data', (chunk: Buffer) => {
          stderrBuf += chunk.toString('utf8');
        });

        child.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });

        child.on('close', (code) => {
          clearTimeout(timer);
          if (stdoutBuf.trim()) {
            processLine(stdoutBuf);
          }

          if (timedOut) {
            reject(new Error(`اجرای agy پس از ${timeoutSec} ثانیه متوقف شد (timeout).`));
            return;
          }

          const status =
            terminalResult && typeof terminalResult.status === 'string'
              ? terminalResult.status
              : '';
          const errText =
            terminalResult && typeof terminalResult.error === 'string'
              ? terminalResult.error
              : '';

          if (status && status !== 'SUCCESS') {
            const detail = errText || stderrBuf.trim() || `status=${status}`;
            reject(new Error(addAuthGuidanceIfNeeded(`agy CLI error (${status}): ${detail}`)));
            return;
          }

          if (!terminalResult && code !== 0) {
            const detail = stderrBuf.trim() || `exit code ${code}`;
            reject(new Error(addAuthGuidanceIfNeeded(`agy CLI failed (${code}): ${detail}`)));
            return;
          }

          const responseText =
            terminalResult && typeof terminalResult.response === 'string'
              ? terminalResult.response
              : textDeltas.join('');

          resolve({
            text: responseText,
            structuredOutput: terminalResult?.structured_output,
            conversationId,
            durationSeconds:
              typeof terminalResult?.duration_seconds === 'number'
                ? terminalResult.duration_seconds
                : undefined,
            numTurns:
              typeof terminalResult?.num_turns === 'number'
                ? terminalResult.num_turns
                : undefined,
            usage: parseUsage(terminalResult?.usage),
          });
        });

        const payload =
          JSON.stringify({
            event: 'user',
            message: { content: params.prompt },
          }) + '\n';
        child.stdin.write(payload, 'utf8');
        child.stdin.end();
      });
    } finally {
      fs.rmSync(runDir, { recursive: true, force: true });
    }
  }

  public async cleanConversations(ids: string[]): Promise<number> {
    const uniqueIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
    if (uniqueIds.length === 0) return 0;

    const resolved = resolveAgyBinary(this.binaryPath);
    if (!resolved.found || !resolved.resolvedPath) return 0;

    try {
      const res = await runSimpleCommand({
        command: resolved.resolvedPath,
        args: [...this.commandPrefixArgs, 'conversations', 'clean', '--yes', ...uniqueIds],
        timeoutMs: 15_000,
      });
      return res.code === 0 ? uniqueIds.length : 0;
    } catch {
      return 0;
    }
  }
}

interface ScopedSessionEntry {
  conversationId: string;
  turns: number;
  updatedAt: number;
}

export class AgySessionManager {
  private readonly episodeSessions = new Map<string, ScopedSessionEntry>();
  private readonly uncleanedIds = new Set<string>();
  private totalRuns = 0;
  private cleanedConversations = 0;
  private lastRunTokens: number | null = null;
  private lastRunDurationSec: number | null = null;

  constructor(
    private readonly client: AgyCliClient,
    private config: AgySessionManagerConfig
  ) {}

  public updateConfig(next: AgySessionManagerConfig): void {
    this.config = { ...next };
  }

  public getClient(): AgyCliClient {
    return this.client;
  }

  private recordRunMetrics(res: AgyRunResult): void {
    this.totalRuns += 1;
    if (res.usage) {
      this.lastRunTokens = res.usage.totalTokens;
    }
    if (typeof res.durationSeconds === 'number') {
      this.lastRunDurationSec = res.durationSeconds;
    }
  }

  private async cleanupConversationIds(ids: string[]): Promise<number> {
    const cleanable = [...new Set(ids.map((i) => i.trim()).filter(Boolean))];
    if (cleanable.length === 0) return 0;
    const cleaned = await this.client.cleanConversations(cleanable);
    for (const id of cleanable) {
      this.uncleanedIds.delete(id);
    }
    this.cleanedConversations += cleaned;
    return cleaned;
  }

  /**
   * Runs a single stateless/isolated prompt without reusing any prior session.
   */
  public async runIsolated(
    params: Omit<AgyRunPromptParams, 'conversationId'>
  ): Promise<AgyRunResult> {
    const res = await this.client.runPrompt({ ...params, conversationId: undefined });
    this.recordRunMetrics(res);

    if (res.conversationId) {
      if (this.config.autoCleanupSessions) {
        await this.cleanupConversationIds([res.conversationId]);
      } else {
        this.uncleanedIds.add(res.conversationId);
      }
    }

    return res;
  }

  /**
   * Runs a prompt scoped by episode (when `sessionStrategy === 'per-episode'`),
   * automatically rotating & cleaning up once `maxTurnsPerSession` is reached.
   */
  public async runScoped(
    scopeKey: string | undefined,
    params: Omit<AgyRunPromptParams, 'conversationId'>
  ): Promise<AgyRunResult> {
    if (this.config.sessionStrategy === 'fresh' || !scopeKey) {
      return this.runIsolated(params);
    }

    const existing = this.episodeSessions.get(scopeKey);
    if (existing && existing.turns >= this.config.maxTurnsPerSession) {
      this.episodeSessions.delete(scopeKey);
      if (this.config.autoCleanupSessions) {
        await this.cleanupConversationIds([existing.conversationId]);
      } else {
        this.uncleanedIds.add(existing.conversationId);
      }
    }

    const currentEntry = this.episodeSessions.get(scopeKey);
    let res: AgyRunResult;
    let activeTurns = currentEntry?.turns ?? 0;

    try {
      res = await this.client.runPrompt({
        ...params,
        conversationId: currentEntry?.conversationId,
      });
    } catch (err) {
      // If resuming a prior conversation failed (e.g. deleted externally), drop it and retry once fresh.
      if (currentEntry?.conversationId) {
        this.episodeSessions.delete(scopeKey);
        this.uncleanedIds.delete(currentEntry.conversationId);
        activeTurns = 0;
        res = await this.client.runPrompt({ ...params, conversationId: undefined });
      } else {
        throw err;
      }
    }

    this.recordRunMetrics(res);

    if (res.conversationId) {
      this.episodeSessions.set(scopeKey, {
        conversationId: res.conversationId,
        turns: activeTurns + 1,
        updatedAt: Date.now(),
      });
      this.uncleanedIds.add(res.conversationId);
    }

    return res;
  }

  public async resetSessions(
    scopeKey?: string
  ): Promise<{ cleanedCount: number; activeEpisodeSessions: number }> {
    const idsToClean: string[] = [];

    if (scopeKey) {
      const entry = this.episodeSessions.get(scopeKey);
      if (entry) {
        this.episodeSessions.delete(scopeKey);
        idsToClean.push(entry.conversationId);
      }
    } else {
      for (const entry of this.episodeSessions.values()) {
        idsToClean.push(entry.conversationId);
      }
      this.episodeSessions.clear();
      for (const id of this.uncleanedIds) {
        idsToClean.push(id);
      }
    }

    const cleanedCount = await this.cleanupConversationIds(idsToClean);
    return {
      cleanedCount,
      activeEpisodeSessions: this.episodeSessions.size,
    };
  }

  public getStats(): AgySessionStats {
    return {
      strategy: this.config.sessionStrategy,
      activeEpisodeSessions: this.episodeSessions.size,
      totalRuns: this.totalRuns,
      cleanedConversations: this.cleanedConversations,
      lastRunTokens: this.lastRunTokens,
      lastRunDurationSec: this.lastRunDurationSec,
    };
  }
}
