import {
  AgyCliClient,
  AgyScriptGenerator,
  AgySessionManager,
  AgySessionStats,
  AgyTranscribeProvider,
  GeminiScriptGenerator,
  GeminiTranscribeProvider,
  ScriptGeneratorLike,
  TranscribeProvider,
  resolveAgyBinary,
} from '@studio/providers';
import {
  AiProviderConfig,
  AiProviderConfigPatchSchema,
  AiProviderConfigSchema,
  AiProviderMode,
} from '@studio/schema';
import { SettingsRepository } from '../repositories/settings.repo.js';

const SETTINGS_KEY = 'aiProviderConfig';

export interface AiProviderStatus {
  mode: AiProviderMode;
  config: AiProviderConfig;
  ttsProvider: 'gemini-api';
  agyInstalled: boolean;
  agyResolvedPath: string | null;
  agyAuthenticated: boolean | null;
  agyStatusMessage: string;
  sessions: AgySessionStats;
}

export interface AiProviderManagerOptions {
  commandPrefixArgs?: string[];
}

function readEnvDefaultConfig(): AiProviderConfig {
  const rawMode = process.env.AI_PROVIDER_MODE?.trim();
  const mode: AiProviderMode = rawMode === 'agy' ? 'agy' : 'api';
  const agyBinaryPath = process.env.AGY_CLI_PATH?.trim() || 'agy';
  const agyModel = process.env.AGY_MODEL?.trim() || '';
  const rawEffort = process.env.AGY_EFFORT?.trim() || '';
  const agyEffort = ['low', 'medium', 'high', 'xhigh', 'max'].includes(rawEffort)
    ? rawEffort
    : '';

  return AiProviderConfigSchema.parse({
    mode,
    agyBinaryPath,
    agyModel,
    agyEffort,
  });
}

export class AiProviderManager {
  private client: AgyCliClient;
  private sessionManager: AgySessionManager;
  private commandPrefixArgs: string[];
  private lastAuthCheck: {
    authenticated: boolean;
    message: string;
    checkedAt: string;
  } | null = null;

  constructor(
    private readonly settingsRepo: SettingsRepository,
    private readonly defaultScriptGenerator: GeminiScriptGenerator,
    options: AiProviderManagerOptions = {}
  ) {
    this.commandPrefixArgs = options.commandPrefixArgs ? [...options.commandPrefixArgs] : [];
    const cfg = this.getConfig();
    this.client = this.buildClient(cfg);
    this.sessionManager = new AgySessionManager(this.client, {
      sessionStrategy: cfg.sessionStrategy,
      maxTurnsPerSession: cfg.maxTurnsPerSession,
      autoCleanupSessions: cfg.autoCleanupSessions,
    });
  }

  private buildClient(cfg: AiProviderConfig): AgyCliClient {
    return new AgyCliClient({
      binaryPath: cfg.agyBinaryPath,
      commandPrefixArgs: this.commandPrefixArgs,
      model: cfg.agyModel,
      effort: cfg.agyEffort,
      timeoutSec: cfg.agyTimeoutSec,
    });
  }

  public setCommandPrefixArgs(prefixArgs: string[]): void {
    this.commandPrefixArgs = [...prefixArgs];
    this.client.updateOptions({ commandPrefixArgs: this.commandPrefixArgs });
  }

  public getConfig(): AiProviderConfig {
    const saved = this.settingsRepo.get<Record<string, unknown> | null>(SETTINGS_KEY, null);
    if (saved && typeof saved === 'object') {
      return AiProviderConfigSchema.parse(saved);
    }
    return readEnvDefaultConfig();
  }

  public updateConfig(patch: unknown): AiProviderConfig {
    const parsedPatch = AiProviderConfigPatchSchema.parse(patch ?? {});
    const current = this.getConfig();
    const next = AiProviderConfigSchema.parse({
      ...current,
      ...parsedPatch,
    });
    this.settingsRepo.set(SETTINGS_KEY, next);

    const binaryChanged = next.agyBinaryPath.trim() !== current.agyBinaryPath.trim();
    if (binaryChanged) {
      this.lastAuthCheck = null;
      this.client = this.buildClient(next);
      this.sessionManager = new AgySessionManager(this.client, {
        sessionStrategy: next.sessionStrategy,
        maxTurnsPerSession: next.maxTurnsPerSession,
        autoCleanupSessions: next.autoCleanupSessions,
      });
    } else {
      this.client.updateOptions({
        binaryPath: next.agyBinaryPath,
        commandPrefixArgs: this.commandPrefixArgs,
        model: next.agyModel,
        effort: next.agyEffort,
        timeoutSec: next.agyTimeoutSec,
      });
      this.sessionManager.updateConfig({
        sessionStrategy: next.sessionStrategy,
        maxTurnsPerSession: next.maxTurnsPerSession,
        autoCleanupSessions: next.autoCleanupSessions,
      });
    }

    return next;
  }

  public async getStatus(options: { checkLive?: boolean } = {}): Promise<AiProviderStatus> {
    const config = this.getConfig();
    const resolved = resolveAgyBinary(config.agyBinaryPath);

    if (options.checkLive) {
      const live = await this.client.checkStatus();
      this.lastAuthCheck = {
        authenticated: live.authenticated,
        message: live.message,
        checkedAt: new Date().toISOString(),
      };
      return {
        mode: config.mode,
        config,
        ttsProvider: 'gemini-api',
        agyInstalled: live.installed,
        agyResolvedPath: live.resolvedPath,
        agyAuthenticated: live.authenticated,
        agyStatusMessage: live.message,
        sessions: this.sessionManager.getStats(),
      };
    }

    const agyInstalled = resolved.found;
    let agyAuthenticated: boolean | null = null;
    let agyStatusMessage = '';

    if (!agyInstalled) {
      agyAuthenticated = false;
      agyStatusMessage =
        'فایل اجرایی agy یافت نشد. Antigravity CLI را نصب کنید یا مسیر آن را تنظیم کنید.';
    } else if (this.lastAuthCheck) {
      agyAuthenticated = this.lastAuthCheck.authenticated;
      agyStatusMessage = this.lastAuthCheck.message;
    } else {
      agyStatusMessage = 'برای بررسی وضعیت ورود به اکانت، دکمه بررسی اتصال agy را بزنید.';
    }

    return {
      mode: config.mode,
      config,
      ttsProvider: 'gemini-api',
      agyInstalled,
      agyResolvedPath: resolved.resolvedPath,
      agyAuthenticated,
      agyStatusMessage,
      sessions: this.sessionManager.getStats(),
    };
  }

  public getScriptGenerator(): ScriptGeneratorLike {
    const config = this.getConfig();
    if (config.mode === 'agy') {
      return new AgyScriptGenerator(this.sessionManager);
    }
    return this.defaultScriptGenerator;
  }

  public getTranscribeProvider(): TranscribeProvider {
    const config = this.getConfig();
    if (config.mode === 'agy' && config.useAgyForAlign) {
      return new AgyTranscribeProvider(this.sessionManager);
    }
    return new GeminiTranscribeProvider();
  }

  public async resetSessions(
    episodeId?: string
  ): Promise<{ cleanedCount: number; activeEpisodeSessions: number }> {
    return this.sessionManager.resetSessions(episodeId);
  }
}
