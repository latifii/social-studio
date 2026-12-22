import type { Server } from 'node:http';
import { loadEnvFile, resolveStudioPaths, StudioPaths } from './config.js';
import { createExpressApp } from './app.js';
import { createStudioRuntime, StudioRuntime } from './runtime.js';
import {
  RuntimeSession,
  createRuntimeSession,
  removeSessionFile,
  writeSessionFile,
} from './security.js';

export interface StartedStudioServer {
  port: number;
  baseUrl: string;
  session: RuntimeSession;
  runtime: StudioRuntime;
  server: Server;
  close: () => Promise<void>;
}

export async function startStudioServer(options: {
  port?: number;
  paths?: Partial<StudioPaths>;
  webDistDir?: string;
} = {}): Promise<StartedStudioServer> {
  const desiredPort = options.port ?? Number(process.env.PORT || 3333);
  const runtime = createStudioRuntime(options.paths);
  const session = createRuntimeSession(desiredPort);
  let actualPort = desiredPort;

  const { app } = createExpressApp(runtime, {
    session,
    getPort: () => actualPort,
    webDistDir: options.webDistDir,
  });

  const server = await new Promise<Server>((resolve, reject) => {
    const srv = app.listen(desiredPort, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr !== 'string') {
        actualPort = addr.port;
        session.port = actualPort;
      }
      resolve(srv);
    });
    srv.once('error', reject);
  });

  writeSessionFile(runtime.paths.dataDir, session);
  runtime.queue.recoverOnStartup();

  const close = async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    removeSessionFile(runtime.paths.dataDir, session.pid);
    await runtime.close();
  };

  return {
    port: actualPort,
    baseUrl: `http://127.0.0.1:${actualPort}`,
    session,
    runtime,
    server,
    close,
  };
}

const isEntrypoint =
  process.argv[1] &&
  (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isEntrypoint) {
  loadEnvFile(resolveStudioPaths().repoRoot);
  startStudioServer()
    .then((started) => {
      console.log(`Studio server listening on ${started.baseUrl}`);
      const shutdown = () => {
        void started.close().then(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start studio server:', err);
      process.exit(1);
    });
}
