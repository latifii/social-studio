import { Shot } from '@studio/schema';

export interface FlowAccountStatus {
  connected: boolean;
  accountLabel?: string;
  creditsRemaining?: number | null;
  outputRoot?: string;
  message?: string;
}

export interface MediaGenerateResult {
  externalJobId: string;
  status: 'queued' | 'done' | 'needs_review';
  localFilePath?: string;
  creditsSpent?: number;
}

export interface MediaProvider {
  readonly id: string;
  getStatus(): Promise<FlowAccountStatus>;
  generateShot(params: {
    project: string;
    shot: Shot;
    resolvedPrompt: string;
    maxCredits: number;
  }): Promise<MediaGenerateResult>;
  waitJob(externalJobId: string): Promise<MediaGenerateResult>;
  downloadJob(externalJobId: string, outDir: string): Promise<string>;
}

export class NotImplementedMediaProviderError extends Error {
  constructor(providerId: string) {
    super(`MediaProvider "${providerId}" is a Phase 2/3 adapter stub and not implemented yet`);
    this.name = 'NotImplementedMediaProviderError';
  }
}

export class HiggsfieldMediaProvider implements MediaProvider {
  public readonly id = 'higgsfield';

  async getStatus(): Promise<FlowAccountStatus> {
    throw new NotImplementedMediaProviderError(this.id);
  }
  async generateShot(): Promise<MediaGenerateResult> {
    throw new NotImplementedMediaProviderError(this.id);
  }
  async waitJob(): Promise<MediaGenerateResult> {
    throw new NotImplementedMediaProviderError(this.id);
  }
  async downloadJob(): Promise<string> {
    throw new NotImplementedMediaProviderError(this.id);
  }
}
