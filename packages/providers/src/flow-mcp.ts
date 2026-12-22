import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Shot } from '@studio/schema';
import {
  EnsureFlowCharacterParams,
  EnsureFlowCharacterResult,
  FlowAccountStatus,
  FlowCharacterInfo,
  MediaGenerateResult,
  MediaProvider,
} from './media.js';

export interface FlowMcpClientOptions {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export class FlowAuthOrCreditError extends Error {
  public readonly code: 'auth_required' | 'out_of_credits';
  public readonly rawMessage: string;

  constructor(code: 'auth_required' | 'out_of_credits', message: string) {
    super(message);
    this.name = 'FlowAuthOrCreditError';
    this.code = code;
    this.rawMessage = message;
  }
}

export function classifyFlowError(message: string): 'auth_required' | 'out_of_credits' | null {
  const lower = message.toLowerCase();
  if (
    lower.includes('insufficient credits') ||
    lower.includes('out of credits') ||
    lower.includes('0 credits') ||
    lower.includes('not enough credits') ||
    lower.includes('no credits') ||
    lower.includes('credits left: 0') ||
    lower.includes('credit limit')
  ) {
    return 'out_of_credits';
  }
  if (
    lower.includes('not signed in') ||
    lower.includes('sign in') ||
    lower.includes('signed out') ||
    lower.includes('login') ||
    lower.includes('log in')
  ) {
    return 'auth_required';
  }
  return null;
}

function throwIfAuthOrCreditError(message?: string | null): void {
  if (!message) return;
  const kind = classifyFlowError(message);
  if (kind) {
    throw new FlowAuthOrCreditError(kind, message);
  }
}

export function isFlowTabBusyError(message?: string | null): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('generation is running in the flow tab') ||
    lower.includes('wait for it to finish (flow_wait)') ||
    (lower.includes('flow tab') && lower.includes('flow_wait')) ||
    lower.includes('another generation is already running')
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseToolTextJson(res: { content?: Array<{ type?: string; text?: string }>; isError?: boolean }): unknown {
  const textPart = res.content?.find((c) => c.type === 'text' && typeof c.text === 'string')?.text;
  if (!textPart) return {};
  try {
    return JSON.parse(textPart);
  } catch {
    return { raw: textPart };
  }
}

function sanitizeProjectFolder(project: string): string {
  return project.replace(/[^\w.-]+/g, '_');
}

function resolveDownloadedPath(candidate: string, project: string, explicitDir?: string): string {
  if (!candidate) return '';
  if (path.isAbsolute(candidate) && fs.existsSync(candidate)) {
    return candidate;
  }
  const safeProject = sanitizeProjectFolder(project);
  const dirs = [
    explicitDir,
    process.env.FLOW_DOWNLOAD_DIR?.trim(),
    process.env.FLOW_MCP_OUTPUT?.trim()
      ? path.join(process.env.FLOW_MCP_OUTPUT.trim(), safeProject)
      : undefined,
    path.join(os.homedir(), 'flow-mcp-out', safeProject),
    path.join(os.homedir(), '.flow-mcp', 'downloads', safeProject),
    path.join(os.homedir(), '.flow-mcp', 'downloads', project),
  ].filter((d): d is string => Boolean(d));

  for (const dir of dirs) {
    const joined = path.join(dir, candidate);
    if (fs.existsSync(joined)) return joined;
    const baseJoined = path.join(dir, path.basename(candidate));
    if (fs.existsSync(baseJoined)) return baseJoined;
  }
  return candidate;
}

/**
 * Path A MediaProvider: connects directly to an external flow-mcp stdio server
 * using @modelcontextprotocol/sdk Client.
 */
export class FlowMcpClientMediaProvider implements MediaProvider {
  public readonly id = 'flow-mcp';
  private client: Client | null = null;
  private transport: StdioClientTransport | null = null;

  constructor(private readonly options: FlowMcpClientOptions) {}

  private async ensureConnected(): Promise<Client> {
    if (this.client) return this.client;

    this.transport = new StdioClientTransport({
      command: this.options.command,
      args: this.options.args ?? [],
      env: this.options.env,
    });

    const client = new Client(
      { name: 'create-social-studio-server', version: '1.0.0' },
      { capabilities: {} }
    );
    await client.connect(this.transport);
    this.client = client;
    return client;
  }

  public async getStatus(): Promise<FlowAccountStatus> {
    const client = await this.ensureConnected();
    const res = (await client.callTool({
      name: 'flow_status',
      arguments: { detailed: true },
    })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
    const data = parseToolTextJson(res) as {
      error?: string;
      raw?: string;
      signedIn?: boolean;
      connected?: boolean;
      creditsRemaining?: number;
      credits?: number;
      message?: string;
      output_root?: string;
      pacing?: string;
      flow?: {
        signedIn?: boolean;
        inProject?: boolean;
        plan?: string;
        credits_remaining?: number;
        creditsRemaining?: number;
        hint?: string;
      };
    };

    if (res.isError && data.error) {
      throw new Error(data.error);
    }

    const connected = Boolean(
      data.flow ? data.flow.signedIn : (data.connected ?? data.signedIn ?? true)
    );
    const creditsRemaining =
      typeof data.flow?.credits_remaining === 'number'
        ? data.flow.credits_remaining
        : typeof data.flow?.creditsRemaining === 'number'
          ? data.flow.creditsRemaining
          : typeof data.creditsRemaining === 'number'
            ? data.creditsRemaining
            : typeof data.credits === 'number'
              ? data.credits
              : null;

    const message =
      data.flow?.hint ??
      data.pacing ??
      data.message ??
      data.error ??
      data.raw;

    return {
      connected,
      creditsRemaining,
      outputRoot: data.output_root,
      message,
    };
  }

  /**
   * Wait until any currently running generation in the Flow browser tab finishes
   * by calling flow_wait (with no job_ids = wait for all active jobs).
   */
  private async waitForFlowTabIdle(maxWaitMs = 5 * 60_000): Promise<void> {
    const client = await this.ensureConnected();
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const res = (await client.callTool({
        name: 'flow_wait',
        arguments: { timeout_seconds: 40 },
      })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
      const data = parseToolTextJson(res) as {
        error?: string;
        raw?: string;
        finished?: boolean;
      };
      const errText = data.error ?? (res.isError ? data.raw : undefined);
      throwIfAuthOrCreditError(errText);
      if (data.finished !== false) {
        await sleepMs(2_000);
        return;
      }
    }
  }

  public async generateShot(params: {
    project: string;
    shot: Shot;
    resolvedPrompt: string;
    maxCredits: number;
  }): Promise<MediaGenerateResult> {
    const client = await this.ensureConnected();
    const { shot } = params;
    const scene: Record<string, unknown> = {
      type: shot.type,
      prompt: params.resolvedPrompt,
      aspect_ratio: shot.aspectRatio,
      max_credits: params.maxCredits,
      on_screen_text: false,
    };
    if (shot.type === 'video' && shot.durationSec !== undefined) {
      scene.duration = shot.durationSec;
    }
    if (shot.model && shot.model !== 'default') {
      scene.model = shot.model;
    }
    if (shot.referenceAssetKeys && shot.referenceAssetKeys.length > 0) {
      scene.reference_images = shot.referenceAssetKeys;
    }
    if (shot.variants !== undefined) {
      scene.variants = shot.variants;
    }

    const maxAttempts = 4;
    let res!: { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
    let data!: {
      error?: string;
      raw?: string;
      jobIds?: string[];
      jobId?: string;
      creditsSpent?: number;
      needsReview?: boolean;
      jobs?: Array<{
        id?: string;
        status?: string;
        credits?: number;
        files?: string[];
        error?: string;
        note?: string;
      }>;
    };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      res = (await client.callTool({
        name: 'flow_generate',
        arguments: {
          project: params.project,
          scenes: [scene],
        },
      })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };

      data = parseToolTextJson(res) as typeof data;
      const errText = data.error ?? data.jobs?.[0]?.error ?? (res.isError ? data.raw : undefined);
      throwIfAuthOrCreditError(errText);

      if ((res.isError || data.error) && isFlowTabBusyError(errText) && attempt < maxAttempts) {
        await this.waitForFlowTabIdle();
        continue;
      }
      if (res.isError || data.error) {
        throw new Error(errText || 'flow_generate failed');
      }
      break;
    }

    const firstJob = data.jobs?.[0];
    const externalJobId = firstJob?.id ?? data.jobIds?.[0] ?? data.jobId ?? `flow-${Date.now()}`;
    const status: MediaGenerateResult['status'] =
      data.needsReview || firstJob?.status === 'needs_review'
        ? 'needs_review'
        : firstJob?.status === 'done'
          ? 'done'
          : 'queued';

    return {
      externalJobId,
      status,
      localFilePath: firstJob?.files?.[0],
      creditsSpent: firstJob?.credits ?? data.creditsSpent,
    };
  }

  public async waitJob(
    externalJobId: string,
    opts: { maxWaitMs?: number; signal?: AbortSignal } = {}
  ): Promise<MediaGenerateResult> {
    const client = await this.ensureConnected();
    const maxWaitMs = opts.maxWaitMs ?? 15 * 60_000;
    const deadline = Date.now() + maxWaitMs;

    while (true) {
      if (opts.signal?.aborted) {
        throw new Error('Cancelled while waiting for Flow job');
      }

      const res = (await client.callTool({
        name: 'flow_wait',
        arguments: { job_ids: [externalJobId], timeout_seconds: 40 },
      })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };

      const data = parseToolTextJson(res) as {
        error?: string;
        raw?: string;
        finished?: boolean;
        pacing?: string;
        status?: 'queued' | 'done' | 'needs_review' | 'failed';
        filePath?: string;
        creditsSpent?: number;
        jobs?: Array<{
          id?: string;
          status?: string;
          files?: string[];
          credits?: number;
          error?: string;
          note?: string;
        }>;
      };

      const errText = data.error ?? data.pacing ?? (res.isError ? data.raw : undefined);
      throwIfAuthOrCreditError(errText);
      if (res.isError || data.error) {
        throw new Error(errText || 'flow_wait failed');
      }

      const job = data.jobs?.find((j) => j.id === externalJobId) ?? data.jobs?.[0];
      if (job) {
        if (job.error) {
          throwIfAuthOrCreditError(job.error);
          if (job.status === 'failed' || job.status === 'needs_review') {
            throw new Error(job.error);
          }
        }
        if (job.status === 'done') {
          return {
            externalJobId,
            status: 'done',
            localFilePath: job.files?.[0] ?? data.filePath,
            creditsSpent: job.credits ?? data.creditsSpent,
          };
        }
        if (job.status === 'needs_review') {
          throw new FlowAuthOrCreditError(
            classifyFlowError(job.note ?? job.error ?? 'Flow needs review') ?? 'out_of_credits',
            job.note ?? job.error ?? 'Flow job requires review'
          );
        }
        if (job.status === 'failed') {
          throw new Error(job.error || job.note || `Flow job ${externalJobId} failed`);
        }
        if (data.finished === false && Date.now() < deadline) {
          continue;
        }
      }

      if (data.status === 'needs_review') {
        throw new FlowAuthOrCreditError('out_of_credits', data.pacing || 'Flow job needs review');
      }
      if (data.status === 'failed') {
        throw new Error(data.pacing || `Flow job ${externalJobId} failed`);
      }

      if (data.finished === false && Date.now() < deadline) {
        continue;
      }

      return {
        externalJobId,
        status: data.status === 'queued' ? 'queued' : 'done',
        localFilePath: data.filePath ?? job?.files?.[0],
        creditsSpent: data.creditsSpent ?? job?.credits,
      };
    }
  }

  public async downloadJob(
    externalJobId: string,
    outDir: string,
    opts?: { assetTitle?: string }
  ): Promise<string> {
    const client = await this.ensureConnected();
    const res = (await client.callTool({
      name: 'flow_download',
      arguments: {
        project: outDir,
        assets: [opts?.assetTitle ?? externalJobId],
      },
    })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };

    const data = parseToolTextJson(res) as {
      error?: string;
      raw?: string;
      dir?: string;
      filePath?: string;
      files?: string[];
    };

    const errText = data.error ?? (res.isError ? data.raw : undefined);
    throwIfAuthOrCreditError(errText);
    if (res.isError || data.error) {
      throw new Error(errText || 'flow_download failed');
    }

    const candidate = data.filePath ?? data.files?.[0] ?? '';
    return resolveDownloadedPath(candidate, outDir, data.dir);
  }

  public async listCharacters(): Promise<FlowCharacterInfo[]> {
    const client = await this.ensureConnected();
    const res = (await client.callTool({
      name: 'flow_characters',
      arguments: {},
    })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };

    const data = parseToolTextJson(res) as {
      error?: string;
      raw?: string;
      characters?: unknown[];
      items?: unknown[];
      assets?: unknown[];
    };

    const errText = data.error ?? (res.isError ? data.raw : undefined);
    throwIfAuthOrCreditError(errText);
    if (res.isError || data.error) {
      throw new Error(errText || 'flow_characters failed');
    }

    const list = Array.isArray(data)
      ? (data as unknown[])
      : Array.isArray(data.characters)
        ? data.characters
        : Array.isArray(data.items)
          ? data.items
          : Array.isArray(data.assets)
            ? data.assets
            : [];

    const out: FlowCharacterInfo[] = [];
    for (const entry of list) {
      if (typeof entry === 'string' && entry.trim()) {
        out.push({ name: entry.trim() });
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const name = String(obj.name ?? obj.title ?? obj.id ?? '').trim();
        if (!name) continue;
        const imagePath =
          typeof obj.imagePath === 'string'
            ? obj.imagePath
            : typeof obj.filePath === 'string'
              ? obj.filePath
              : typeof obj.file === 'string'
                ? obj.file
                : undefined;
        out.push({ name, imagePath });
      }
    }
    return out;
  }

  public async ensureCharacter(
    params: EnsureFlowCharacterParams
  ): Promise<EnsureFlowCharacterResult> {
    const cleanName = params.name.trim().slice(0, 60);
    if (!cleanName) {
      throw new Error('Character name is required');
    }

    // 1. Check if already created in Google Flow Characters section
    try {
      const existingList = await this.listCharacters();
      const found = existingList.find(
        (c) => c.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (found) {
        return {
          name: found.name,
          assetRef: `asset:${found.name}`,
          created: false,
          localFilePath: found.imagePath,
        };
      }
    } catch {
      // If listing fails transiently, fall through to create
    }

    // 2. Create character ONCE in Google Flow's Characters section
    const client = await this.ensureConnected();
    const args: Record<string, unknown> = { name: cleanName };
    if (params.image) {
      args.image = params.image;
      if (params.look?.trim()) {
        args.look = params.look.trim().slice(0, 1200);
      }
    } else {
      args.describe = (params.describe?.trim() || cleanName).slice(0, 1200);
      args.aspect_ratio = params.aspectRatio ?? '3:4';
    }

    const maxAttempts = 4;
    let res!: { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
    let data!: {
      error?: string;
      raw?: string;
      status?: string;
      name?: string;
      filePath?: string;
      imagePath?: string;
      portrait?: string;
      files?: string[];
      jobId?: string;
      task_id?: string;
      jobs?: Array<{ id?: string; status?: string; files?: string[]; error?: string }>;
    };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      res = (await client.callTool({
        name: 'flow_character',
        arguments: args,
      })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };

      data = parseToolTextJson(res) as typeof data;
      const errText = data.error ?? data.jobs?.[0]?.error ?? (res.isError ? data.raw : undefined);
      throwIfAuthOrCreditError(errText);

      if ((res.isError || data.error) && isFlowTabBusyError(errText) && attempt < maxAttempts) {
        await this.waitForFlowTabIdle();
        continue;
      }
      if (res.isError || data.error) {
        throw new Error(errText || 'flow_character failed');
      }
      break;
    }

    const savedName = (data.name?.trim() || cleanName).slice(0, 60);
    let localFilePath =
      data.filePath ?? data.imagePath ?? data.portrait ?? data.files?.[0] ?? data.jobs?.[0]?.files?.[0];

    const queuedJobId =
      data.jobs?.[0]?.status && data.jobs[0].status !== 'done'
        ? data.jobs[0].id
        : data.status === 'still_working' && data.task_id
          ? data.task_id
          : !localFilePath && (data.jobId || data.task_id)
            ? (data.jobId ?? data.task_id)
            : undefined;

    if (queuedJobId) {
      const waited = await this.waitJob(queuedJobId);
      localFilePath = waited.localFilePath ?? localFilePath;
    } else if (data.status === 'still_working') {
      await this.waitForFlowTabIdle();
    }

    return {
      name: savedName,
      assetRef: `asset:${savedName}`,
      created: true,
      localFilePath,
    };
  }

  public async close(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = null;
    }
    if (this.transport) {
      await this.transport.close();
      this.transport = null;
    }
  }
}
