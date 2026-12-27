import { GeminiScriptGenerator, LocalDiskStorageAdapter } from '@studio/providers';
import { AiProviderManager } from './ai/ai-provider-manager.js';
import { StudioPaths, createPresetLoader, resolveStudioPaths } from './config.js';
import { DbConnection, openStudioDb } from './db/client.js';
import { StudioEventBus } from './events.js';
import { FlowMcpManager } from './media/flow-mcp-manager.js';
import { MediaGate } from './media/media-gate.js';
import { JobQueue, StudioContext } from './queue/job-queue.js';
import {
  ArtifactsRepository,
  BrandsRepository,
  CostLedgerRepository,
  EpisodesRepository,
  JobsRepository,
  SettingsRepository,
  StepsRepository,
} from './repositories/index.js';
import { GoogleDriveService } from './services/google-drive.service.js';
import { PipelineService } from './services/pipeline.service.js';

export interface StudioRuntime {
  paths: StudioPaths;
  conn: DbConnection;
  ctx: StudioContext;
  queue: JobQueue;
  mediaGate: MediaGate;
  flowMcpManager: FlowMcpManager;
  aiProviderManager: AiProviderManager;
  scriptGenerator: GeminiScriptGenerator;
  googleDrive: GoogleDriveService;
  pipeline: PipelineService;
  eventBus: StudioEventBus;
  close: () => Promise<void>;
}

export function createStudioRuntime(overrides?: Partial<StudioPaths>): StudioRuntime {
  const paths = resolveStudioPaths(overrides);
  const conn = openStudioDb(paths.dbPath);
  const storage = new LocalDiskStorageAdapter(paths.dataDir);
  const loadPreset = createPresetLoader(paths.presetsDir);

  const brandsRepo = new BrandsRepository(conn.db, storage, loadPreset);
  const stepsRepo = new StepsRepository(conn.db);
  const episodesRepo = new EpisodesRepository(conn.db, storage, brandsRepo, stepsRepo);
  const artifactsRepo = new ArtifactsRepository(conn.db, storage);
  const jobsRepo = new JobsRepository(conn.db);
  const costLedgerRepo = new CostLedgerRepository(conn.db);
  const settingsRepo = new SettingsRepository(conn.db);
  const eventBus = new StudioEventBus();
  const flowMcpManager = new FlowMcpManager(settingsRepo);
  const scriptGenerator = new GeminiScriptGenerator();
  const aiProviderManager = new AiProviderManager(settingsRepo, scriptGenerator);
  const googleDrive = new GoogleDriveService(settingsRepo);

  const ctx: StudioContext = {
    paths,
    storage,
    brandsRepo,
    episodesRepo,
    stepsRepo,
    artifactsRepo,
    jobsRepo,
    costLedgerRepo,
    settingsRepo,
    db: conn.db,
    eventBus,
    flowMcpManager,
    aiProviderManager,
    scriptGenerator,
  };

  const queue = new JobQueue(ctx);
  const mediaGate = new MediaGate(ctx);
  const pipeline = new PipelineService(ctx, queue, mediaGate);

  return {
    paths,
    conn,
    ctx,
    queue,
    mediaGate,
    flowMcpManager,
    aiProviderManager,
    scriptGenerator,
    googleDrive,
    pipeline,
    eventBus,
    close: async () => {
      await flowMcpManager.close();
      conn.sqlite.close();
    },
  };
}
