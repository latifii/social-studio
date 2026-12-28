import type {
  AiProviderConfig,
  AiProviderConfigPatch,
  AiProviderMode,
  BrandProfile,
  CaptionWord,
  CoverProps,
  CoverSuggestion,
  DynamicCoverInputProps,
  EpisodeAudioConfig,
  EpisodeCaptions,
  EpisodeBrief,
  FlowMcpConfig,
  ManualMetrics,
  PipelineState,
  PublishInfo,
  Script,
  Shot,
  VideoProps,
  VisualMix,
} from '@studio/schema';

declare global {
  interface Window {
    __STUDIO_SESSION__?: {
      token?: string;
      mediaNonce?: string;
    };
  }
}

let cachedMediaNonce: string | null = window.__STUDIO_SESSION__?.mediaNonce ?? null;

function getTokenHeader(): Record<string, string> {
  const token = window.__STUDIO_SESSION__?.token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function apiRequest<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  timeoutMs?: number
): Promise<T> {
  const isFormData = body instanceof FormData;
  const res = await fetch(path, {
    method,
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    headers: {
      ...getTokenHeader(),
      ...(!isFormData && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${res.status}`);
  }
  return data as T;
}

export async function ensureMediaNonce(): Promise<string> {
  if (cachedMediaNonce) return cachedMediaNonce;
  const res = await apiRequest<{ mediaNonce: string }>('GET', '/api/session');
  cachedMediaNonce = res.mediaNonce;
  return cachedMediaNonce;
}

export function buildMediaUrl(storageKey: string, nonce: string | null): string {
  if (!storageKey) return '';
  if (/^https?:\/\//i.test(storageKey) || storageKey.startsWith('/api/')) {
    return storageKey;
  }
  if (!nonce) return '';
  return `/api/storage/${nonce}/${storageKey.replace(/^\/+/, '')}`;
}

export interface BrandListItem {
  id: string;
  slug: string;
  name: string;
  handle: string;
  versionNumber: number;
  profile: BrandProfile;
}

export interface BrandDetailResponse {
  brand: BrandListItem & {
    activeVersionId: string;
    presetHash: string | null;
  };
  versions: Array<{
    id: string;
    versionNumber: number;
    presetHash: string | null;
    createdAt: string;
  }>;
  previousEpisodes: Array<{
    id: string;
    slug: string;
    episodeNumber: number;
    title: string;
    hook: string | null;
    scriptApproved: boolean;
  }>;
  referenceFiles: string[];
}

export interface EpisodeStepItem {
  id: string;
  step: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'stale';
  inputHash: string | null;
  error: string | null;
}

export interface JobItem {
  id: string;
  episodeId: string;
  type: string;
  status: string;
  progressPct: number;
  error: string | null;
  accountLabel: string | null;
  externalJobId: string | null;
  createdAt: string;
}

export interface ArtifactItem {
  id: string;
  step: string;
  shotKey: string | null;
  storageKey: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number | null;
}

export type ShotVersion = {
  id: string; url: string; mime: string; current: boolean; createdAt: string; credits: number;
};
export type BoardShot = Shot & { locked: boolean; credits: number; versions: ShotVersion[] };

export type MemorySettings = {
  preferences: string; visualStyle: string; videoRate: number; imageRate: number;
};
export type BrandMemory = {
  settings: MemorySettings;
  recent: { title: string; hook: string | null; topic: string }[];
};
export type FlowBudget = {
  limit: number | null; remaining: number | null; spent: number; reserved: number;
  estimate: number; videoRate: number; imageRate: number; approximate: boolean;
  planned: { shotKey: string; type: 'video' | 'image'; credits: number }[];
  cached: string[];
};

export interface LibraryEpisode {
  id: string;
  title: string;
  brandSlug: string;
  episodeNumber: number;
  updatedAt: string;
  publishedAt: string | null;
  stage: PipelineState['stage'];
  active: boolean;
  hasScript: boolean;
  coverUrl: string | null;
  videoUrl: string | null;
  durationMs: number | null;
}

export interface EpisodeDetailResponse {
  episode: {
    id: string;
    brandId: string;
    slug: string;
    episodeNumber: number;
    title: string;
    formatId: string;
    script: Script | null;
    scriptApproved: boolean;
    coverProps: CoverProps | null;
    brief: EpisodeBrief | null;
    visualMix: VisualMix | null;
    audioConfig: EpisodeAudioConfig | null;
    captionSettings: EpisodeCaptions;
    audioApproved: boolean;
    audioApprovedAt: string | null;
    pipelineState: PipelineState;
    storyboard: BoardShot[];
    caption: string | null;
    hashtags: string[];
    publishedAt: string | null;
    postUrl: string | null;
    manualMetrics: ManualMetrics | null;
    captionTxtUrl: string | null;
  };
  brand: BrandListItem;
  steps: EpisodeStepItem[];
  artifacts: ArtifactItem[];
  jobs: JobItem[];
  captions: CaptionWord[];
  previewCoverProps: DynamicCoverInputProps | null;
  previewVideoProps: VideoProps | null;
  qaReport: QaReportResponse | null;
  googleDriveUpload?: GoogleDriveEpisodeUpload | null;
}

export interface GoogleDriveStatus {
  configured: boolean;
  connected: boolean;
  accountEmail: string | null;
  folderId: string;
  clientIdMasked: string;
  hasClientSecret: boolean;
  redirectUri: string;
}

export interface GoogleDriveUploadedFile {
  name: string;
  fileId: string;
  webViewLink: string;
}

export interface GoogleDriveEpisodeUpload {
  episodeId: string;
  uploadedAt: string;
  folderId: string;
  folderName: string;
  folderUrl: string;
  accountEmail: string | null;
  files: GoogleDriveUploadedFile[];
}

export interface QaReportResponse {
  episodeId: string;
  overallStatus: 'pass' | 'warn' | 'fail';
  checkedAt: string;
  measured: {
    videoWidth?: number;
    videoHeight?: number;
    videoFps?: number;
    videoDurationSec?: number;
    loudnessLufs?: number | null;
    truePeakDbtp?: number | null;
    coverWidth?: number;
    coverHeight?: number;
  };
  checks: Array<{
    id: string;
    label: string;
    status: 'pass' | 'warn' | 'fail';
    details: string;
  }>;
  visualAssetsToInspect: Array<{
    label: string;
    mimeType: string;
    url: string;
  }>;
}

export interface PackageBuildResponse {
  inputHash: string;
  cached: boolean;
  captionStorageKey: string;
  zipStorageKey: string;
  zipSizeBytes: number;
  zipSha256: string;
  zipUrl: string;
  captionUrl: string;
}

export interface CostReportResponse {
  byBrand: Array<{
    brandSlug: string;
    brandName: string;
    flowCredits: number;
    ttsChars: number;
    entries: number;
  }>;
  byAccount: Array<{
    accountLabel: string;
    provider: string;
    flowCredits: number;
    entries: number;
  }>;
  recent: Array<{
    id: string;
    brandSlug: string;
    brandName: string;
    episodeTitle: string;
    episodeSlug: string;
    provider: string;
    accountLabel: string | null;
    unitType: string;
    units: number;
    createdAt: string;
  }>;
  totals: {
    flowCredits: number;
    ttsChars: number;
    entries: number;
  };
}

export interface FlowStatus {
  mode: 'direct-mcp' | 'agent-bridge';
  activeFlowAccountLabel: string;
  mediaQueuePaused: boolean;
  connected: boolean;
  creditsRemaining: number | null;
  message?: string;
  updatedAt?: string;
  needsReviewCount: number;
}

export interface AgySessionStats {
  strategy: 'fresh' | 'per-episode';
  activeEpisodeSessions: number;
  totalRuns: number;
  cleanedConversations: number;
  lastRunTokens: number | null;
  lastRunDurationSec: number | null;
}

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

export const studioApi = {
  memory: (slug: string) => apiRequest<BrandMemory>('GET', `/api/brands/${encodeURIComponent(slug)}/memory`),
  saveMemory: (slug: string, settings: MemorySettings) =>
    apiRequest<{ settings: MemorySettings }>('PUT', `/api/brands/${encodeURIComponent(slug)}/memory`, settings),
  budget: (id: string) => apiRequest<FlowBudget>('GET', `/api/episodes/${encodeURIComponent(id)}/budget`),
  saveLimit: (id: string, limit: number | null) =>
    apiRequest<Pick<FlowBudget, 'limit' | 'remaining' | 'spent' | 'reserved'>>(
      'PUT', `/api/episodes/${encodeURIComponent(id)}/budget`, { limit }),

  getPresets: () =>
    apiRequest<{ presets: Array<{ name: string; data: Record<string, unknown> }> }>('GET', '/api/presets'),

  listBrands: () => apiRequest<{ brands: BrandListItem[] }>('GET', '/api/brands'),

  getBrand: (slug: string) =>
    apiRequest<BrandDetailResponse>('GET', `/api/brands/${encodeURIComponent(slug)}`),

  createBrand: (payload: unknown) =>
    apiRequest<{ brand: BrandListItem }>('POST', '/api/brands', payload),

  updateBrand: (slug: string, payload: unknown) =>
    apiRequest<{ brand: BrandListItem }>('PUT', `/api/brands/${encodeURIComponent(slug)}`, payload),

  uploadBrandReference: (slug: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiRequest<{ storageKey: string; brand: BrandListItem }>(
      'POST',
      `/api/brands/${encodeURIComponent(slug)}/references`,
      fd
    );
  },

  deleteBrandReference: (slug: string, filename: string) =>
    apiRequest<{ ok: boolean; brand: BrandListItem }>(
      'DELETE',
      `/api/brands/${encodeURIComponent(slug)}/references/${encodeURIComponent(filename)}`
    ),

  library: () => apiRequest<{ episodes: LibraryEpisode[] }>('GET', '/api/episodes?view=library'),

  listEpisodes: (brandSlug?: string) =>
    apiRequest<{
      episodes: Array<{
        id: string;
        brandId: string;
        slug: string;
        episodeNumber: number;
        title: string;
        formatId: string;
        scriptApproved: boolean;
        steps: EpisodeStepItem[];
      }>;
    }>('GET', brandSlug ? `/api/episodes?brandSlug=${encodeURIComponent(brandSlug)}` : '/api/episodes'),

  createEpisode: (payload: { brandSlug: string; title: string; slug?: string }) =>
    apiRequest<{ episode: { id: string; slug: string } }>('POST', '/api/episodes', payload),

  deleteEpisode: (id: string) =>
    apiRequest<{ ok: boolean; id: string }>('DELETE', `/api/episodes/${encodeURIComponent(id)}`),

  getEpisode: (id: string, timeoutMs?: number) =>
    apiRequest<EpisodeDetailResponse>('GET', `/api/episodes/${encodeURIComponent(id)}`, undefined, timeoutMs),

  saveScript: (id: string, script: Script, narrationOnly = false) =>
    apiRequest<{ warnings: string[]; estimatedDurationSec: number; structureChanged: boolean }>(
      'PUT',
      `/api/episodes/${encodeURIComponent(id)}/script${narrationOnly ? '?narrationOnly=true' : ''}`,
      script, narrationOnly ? 20000 : undefined
    ),

  uploadBriefSource: (id: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiRequest<
      | { kind: 'image'; storageKey: string; url: string; mimeType: string }
      | { kind: 'text'; title: string; content: string }
    >('POST', `/api/episodes/${encodeURIComponent(id)}/brief/sources`, fd);
  },

  saveBrief: (id: string, brief: EpisodeBrief) =>
    apiRequest<{ brief: EpisodeBrief; visualMix: VisualMix }>(
      'PUT',
      `/api/episodes/${encodeURIComponent(id)}/brief`,
      brief
    ),

  generateScript: (id: string, brief?: EpisodeBrief) =>
    apiRequest<{
      script: Script;
      coverSuggestion: CoverSuggestion;
      coverProps: CoverProps;
      warnings: string[];
      estimatedDurationSec: number;
      repaired: boolean;
    }>('POST', `/api/episodes/${encodeURIComponent(id)}/script/generate`, brief),

  rearrangeScenes: (id: string, sceneMix: VisualMix) =>
    apiRequest<{ script: Script; warnings: string[]; estimatedDurationSec: number }>(
      'POST', `/api/episodes/${encodeURIComponent(id)}/script/revise`, { sceneMix }
    ),
  reviseScript: (id: string, feedback: string) =>
    apiRequest<{
      script: Script;
      coverSuggestion: CoverSuggestion;
      coverProps: CoverProps;
      warnings: string[];
      estimatedDurationSec: number;
      repaired: boolean;
    }>('POST', `/api/episodes/${encodeURIComponent(id)}/script/revise`, { feedback }),

  saveAudioConfig: (id: string, config: EpisodeAudioConfig) =>
    apiRequest<{ audioConfig: EpisodeAudioConfig }>(
      'PUT',
      `/api/episodes/${encodeURIComponent(id)}/audio-config`,
      config, 20000
    ),

  approveAudio: (id: string, autoBuild = true, review = false) =>
    apiRequest<{ pipelineState: PipelineState }>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/audio/approve`,
      { autoBuild, review }
    ),

  startPipeline: (id: string) =>
    apiRequest<{ pipelineState: PipelineState }>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/pipeline/start`
    ),

  resumePipeline: (id: string) =>
    apiRequest<{ pipelineState: PipelineState }>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/pipeline/resume`
    ),

  cancelPipeline: (id: string) =>
    apiRequest<{ pipelineState: PipelineState }>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/pipeline/cancel`
    ),

  editShot: (id: string, key: string, change: { prompt: string } | { locked: boolean } | { versionId: string }) =>
    apiRequest<{ ok: boolean }>('PUT', `/api/episodes/${encodeURIComponent(id)}/shots/${encodeURIComponent(key)}`, change),

  renderBoard: (id: string) =>
    apiRequest<{ pipelineState: PipelineState }>('POST', `/api/episodes/${encodeURIComponent(id)}/storyboard/render`),

  regenerateMotion: (id: string, sceneId: string) =>
    apiRequest<{ alternateLayout: boolean }>(
      'POST', `/api/episodes/${encodeURIComponent(id)}/scenes/${encodeURIComponent(sceneId)}/regenerate-motion`
    ),

  regenerateShot: (id: string, shotKey: string) =>
    apiRequest<{ pipelineState: PipelineState; shotKey: string }>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/shots/${encodeURIComponent(shotKey)}/regenerate`, { review: true }
    ),

  approveEpisode: (id: string) =>
    apiRequest<{ episode: { id: string; scriptApproved: boolean } }>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/approve`
    ),

  saveMeta: (
    id: string,
    meta: { title?: string; caption?: string; hashtags?: string[]; formatId?: string }
  ) => apiRequest('PUT', `/api/episodes/${encodeURIComponent(id)}/meta`, meta),

  saveCoverProps: (id: string, cover: CoverProps) =>
    apiRequest<{ cover: CoverProps }>('PUT', `/api/episodes/${encodeURIComponent(id)}/cover`, cover),

  saveCaptionSettings: (id: string, settings: EpisodeCaptions) =>
    apiRequest<{ captionSettings: EpisodeCaptions }>(
      'PUT', `/api/episodes/${encodeURIComponent(id)}/captions`, settings
    ),

  saveTimestamps: (id: string, captions: CaptionWord[]) =>
    apiRequest<{ captions: CaptionWord[] }>(
      'PUT',
      `/api/episodes/${encodeURIComponent(id)}/timestamps`,
      captions
    ),

  normalizePreview: (id: string, text?: string) =>
    apiRequest<{ sourceText: string; normalizedText: string }>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/normalize-preview`,
      { text }
    ),

  uploadEpisodeAsset: (
    id: string,
    params: { step: 'assets' | 'cover-raw' | 'audio'; shotKey?: string; file: File }
  ) => {
    const fd = new FormData();
    fd.append('step', params.step);
    if (params.shotKey) fd.append('shotKey', params.shotKey);
    fd.append('file', params.file);
    return apiRequest<{ artifact: ArtifactItem }>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/assets`,
      fd, params.step === 'audio' ? 180000 : undefined
    );
  },

  enqueueJob: (
    id: string,
    type: 'tts' | 'align' | 'render_cover' | 'render_video' | 'package',
    force = false
  ) =>
    apiRequest<{ job: JobItem }>('POST', `/api/episodes/${encodeURIComponent(id)}/jobs`, {
      type,
      force,
    }, type === 'tts' ? 20000 : undefined),

  redesignCover: (
    id: string,
    payload: { instructions: string; redesignText?: boolean; autoRender?: boolean }
  ) =>
    apiRequest<{
      cover: CoverProps;
      coverSuggestion: CoverSuggestion;
      mediaJobId: string | null;
      mode: 'direct-mcp' | 'agent-bridge';
      autoRender: boolean;
      provider: string;
    }>('POST', `/api/episodes/${encodeURIComponent(id)}/cover/redesign`, payload),

  runQa: (id: string) =>
    apiRequest<QaReportResponse>('GET', `/api/episodes/${encodeURIComponent(id)}/qa`),

  buildPackage: (id: string, force = false) =>
    apiRequest<PackageBuildResponse>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/package`,
      { force }
    ),

  savePublishInfo: (id: string, payload: PublishInfo) =>
    apiRequest('PUT', `/api/episodes/${encodeURIComponent(id)}/publish`, payload),

  getCostReport: (params: { brandSlug?: string; days?: number } = {}) => {
    const q = new URLSearchParams();
    if (params.brandSlug) q.set('brandSlug', params.brandSlug);
    if (params.days) q.set('days', String(params.days));
    const qs = q.toString();
    return apiRequest<CostReportResponse>('GET', `/api/reports/costs${qs ? `?${qs}` : ''}`);
  },

  getJob: (jobId: string) =>
    apiRequest<{ job: JobItem }>('GET', `/api/jobs/${encodeURIComponent(jobId)}`, undefined, 10000),

  cancelJob: (jobId: string) =>
    apiRequest<{ job: JobItem }>('POST', `/api/jobs/${encodeURIComponent(jobId)}/cancel`, undefined, 15000),

  getFlowStatus: () => apiRequest<FlowStatus>('GET', '/api/flow/status'),

  accountSwitched: (payload: {
    accountLabel: string;
    resumeNeedsReview?: boolean;
    creditsRemaining?: number | null;
  }) =>
    apiRequest<{ status: FlowStatus; resumedJobs: number }>(
      'POST',
      '/api/flow/account-switched',
      payload
    ),

  checkFlowConnection: () =>
    apiRequest<{ status: FlowStatus }>('POST', '/api/flow/check-connection'),

  getFlowMcpSettings: () =>
    apiRequest<FlowMcpConfig & { source: 'settings' | 'env' | 'none' }>(
      'GET',
      '/api/settings/flow-mcp'
    ),

  saveFlowMcpSettings: (payload: FlowMcpConfig) =>
    apiRequest<{ config: FlowMcpConfig & { source: string }; flowStatus: FlowStatus }>(
      'PUT',
      '/api/settings/flow-mcp',
      payload
    ),

  getAiStatus: () => apiRequest<AiProviderStatus>('GET', '/api/ai/status'),

  updateAiProvider: (patch: AiProviderConfigPatch) =>
    apiRequest<{ config: AiProviderConfig; status: AiProviderStatus }>(
      'PUT',
      '/api/settings/ai-provider',
      patch
    ),

  checkAiConnection: () =>
    apiRequest<{ status: AiProviderStatus }>('POST', '/api/ai/check-connection'),

  resetAiSessions: (episodeId?: string) =>
    apiRequest<{ cleanedCount: number; status: AiProviderStatus }>(
      'POST',
      '/api/ai/sessions/reset',
      episodeId ? { episodeId } : {}
    ),

  getGoogleDriveStatus: () =>
    apiRequest<GoogleDriveStatus>('GET', '/api/google-drive/status'),

  saveGoogleDriveConfig: (payload: {
    clientId?: string;
    clientSecret?: string;
    folderId?: string;
  }) => apiRequest<GoogleDriveStatus>('PUT', '/api/google-drive/config', payload),

  getGoogleDriveAuthUrl: () =>
    apiRequest<{ authUrl: string; redirectUri: string }>('POST', '/api/google-drive/auth-url'),

  disconnectGoogleDrive: () =>
    apiRequest<GoogleDriveStatus>('POST', '/api/google-drive/disconnect'),

  uploadEpisodeToGoogleDrive: (id: string) =>
    apiRequest<{ upload: GoogleDriveEpisodeUpload }>(
      'POST',
      `/api/episodes/${encodeURIComponent(id)}/google-drive/upload`
    ),
};

export interface StudioSseEvent {
  type: 'connected' | 'job:updated' | 'episode:updated' | 'brand:updated' | 'flow:updated' | 'ai:updated';
  [key: string]: unknown;
}

export function subscribeStudioEvents(
  onEvent: (ev: StudioSseEvent) => void,
  onConnectionChange?: (connected: boolean) => void
): () => void {
  const controller = new AbortController();
  let stopped = false;

  async function connect() {
    while (!stopped) {
      try {
        const res = await fetch('/api/events', {
          headers: getTokenHeader(),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`SSE HTTP ${res.status}`);
        }
        onConnectionChange?.(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const lines = frame.split('\n');
            let eventType = 'message';
            let dataStr = '';
            for (const line of lines) {
              if (line.startsWith('event:')) eventType = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (dataStr) {
              try {
                const parsed = JSON.parse(dataStr) as Record<string, unknown>;
                onEvent({ type: eventType as StudioSseEvent['type'], ...parsed });
              } catch {
                // ignore malformed SSE chunk
              }
            }
          }
        }
      } catch {
        onConnectionChange?.(false);
        if (!stopped) {
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }
  }

  void connect();
  return () => {
    stopped = true;
    controller.abort();
  };
}

export interface CharacterItem {
  id: string;
  brandId: string;
  episodeId: string | null;
  scope: 'brand' | 'episode';
  source: 'manual' | 'ai';
  name: string;
  flowAssetTitle: string;
  description: string;
  defaultOutfit: string;
  referenceImageKey: string | null;
}

export function listCharacters(brandSlug: string, episodeId?: string) {
  const query = episodeId ? `?episodeId=${encodeURIComponent(episodeId)}` : '';
  return apiRequest<{ characters: CharacterItem[] }>(
    'GET',
    `/api/brands/${encodeURIComponent(brandSlug)}/characters${query}`
  );
}

export function createCharacter(
  brandSlug: string,
  input: {
    scope: 'brand' | 'episode';
    source?: 'manual' | 'ai';
    episodeId?: string | null;
    name: string;
    flowAssetTitle: string;
    description?: string;
    defaultOutfit?: string;
  }
) {
  return apiRequest<{ character: CharacterItem }>(
    'POST',
    `/api/brands/${encodeURIComponent(brandSlug)}/characters`,
    input
  );
}

export function suggestCharacters(
  brandSlug: string,
  input: {
    episodeId?: string;
    scope?: 'brand' | 'episode';
    hint?: string;
    count?: number;
  }
) {
  return apiRequest<{ characters: CharacterItem[] }>(
    'POST',
    `/api/brands/${encodeURIComponent(brandSlug)}/characters/suggest`,
    input
  );
}

export function uploadCharacterImage(id: string, file: File) {
  const form = new FormData();
  form.append('file', file);
  return apiRequest<{ character: CharacterItem; storageKey: string }>(
    'POST',
    `/api/characters/${encodeURIComponent(id)}/image`,
    form
  );
}

export function generateCharacterImage(id: string) {
  return apiRequest<{ character: CharacterItem; storageKey: string }>(
    'POST',
    `/api/characters/${encodeURIComponent(id)}/generate-image`
  );
}

export function deleteCharacter(id: string) {
  return apiRequest<{ ok: boolean; id: string }>(
    'DELETE',
    `/api/characters/${encodeURIComponent(id)}`
  );
}
