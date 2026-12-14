import { FlowAccountStatus, FlowMcpClientMediaProvider } from '@studio/providers';
import { FlowMcpConfig, FlowMcpConfigSchema } from '@studio/schema';
import { SettingsRepository } from '../repositories/settings.repo.js';

export interface ResolvedFlowMcpConfig extends FlowMcpConfig {
  source: 'settings' | 'env' | 'none';
}

function parseEnvArgs(raw: string | undefined): string[] {
  const trimmed = raw?.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v));
      }
    } catch {
      // Fall through to quote-aware split
    }
  }
  const out: string[] = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(trimmed)) !== null) {
    out.push(match[1] ?? match[2] ?? match[3]);
  }
  return out;
}

export class FlowMcpManager {
  private provider: FlowMcpClientMediaProvider | null = null;
  private activeKey: string | null = null;

  constructor(private readonly settingsRepo: SettingsRepository) {}

  public getConfig(): ResolvedFlowMcpConfig {
    const saved = this.settingsRepo.get<FlowMcpConfig | null>('flowMcpConfig', null);
    if (saved && typeof saved.command === 'string' && saved.command.trim()) {
      return {
        command: saved.command.trim(),
        args: Array.isArray(saved.args) ? saved.args.map((a) => String(a)) : [],
        source: 'settings',
      };
    }

    const envCmd = process.env.FLOW_MCP_COMMAND?.trim();
    if (envCmd) {
      return {
        command: envCmd,
        args: parseEnvArgs(process.env.FLOW_MCP_ARGS),
        source: 'env',
      };
    }

    return { command: '', args: [], source: 'none' };
  }

  public async setConfig(raw: unknown): Promise<ResolvedFlowMcpConfig> {
    const parsed = FlowMcpConfigSchema.parse(raw);
    const clean: FlowMcpConfig = {
      command: parsed.command.trim(),
      args: parsed.args.map((a) => a.trim()).filter(Boolean),
    };
    this.settingsRepo.set('flowMcpConfig', clean);
    await this.close();
    return this.getConfig();
  }

  public isConfigured(): boolean {
    return this.getConfig().command.length > 0;
  }

  public async getProvider(): Promise<FlowMcpClientMediaProvider> {
    const cfg = this.getConfig();
    if (!cfg.command) {
      throw new Error('FLOW_MCP_COMMAND is not configured');
    }
    const key = JSON.stringify([cfg.command, cfg.args]);
    if (this.provider && this.activeKey === key) {
      return this.provider;
    }

    await this.close();
    this.provider = new FlowMcpClientMediaProvider({
      command: cfg.command,
      args: cfg.args,
    });
    this.activeKey = key;
    return this.provider;
  }

  public async checkConnection(): Promise<FlowAccountStatus> {
    const provider = await this.getProvider();
    return provider.getStatus();
  }

  public async close(): Promise<void> {
    if (this.provider) {
      try {
        await this.provider.close();
      } catch {
        // Ignore transport close errors during shutdown
      }
      this.provider = null;
      this.activeKey = null;
    }
  }
}
