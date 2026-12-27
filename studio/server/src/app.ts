import fs from 'node:fs';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { createAiRouter } from './routes/ai.routes.js';
import { createBrandsRouter } from './routes/brands.routes.js';
import { createCharactersRouter } from './routes/characters.routes.js';
import { createEpisodesRouter } from './routes/episodes.routes.js';
import { createEventsRouter } from './routes/events.routes.js';
import { createFlowRouter } from './routes/flow.routes.js';
import {
  createGoogleDriveCallbackRouter,
  createGoogleDriveRouter,
} from './routes/google-drive.routes.js';
import { createJobsRouter } from './routes/jobs.routes.js';
import { createReportsRouter } from './routes/reports.routes.js';
import { createStorageRouter } from './routes/storage.routes.js';
import { StudioRuntime } from './runtime.js';
import {
  RuntimeSession,
  createBearerAuthMiddleware,
  createHostCheckMiddleware,
  createOriginCheckMiddleware,
  createRuntimeSession,
} from './security.js';

export interface AppOptions {
  session?: RuntimeSession;
  getPort?: () => number;
  webDistDir?: string;
}

export function createExpressApp(runtime: StudioRuntime, options: AppOptions = {}) {
  const app = express();
  const session = options.session ?? createRuntimeSession(options.getPort?.() ?? 3333);
  const getPort = options.getPort ?? (() => session.port || 3333);

  const getAllowedHosts = () => {
    const p = getPort();
    return [`127.0.0.1:${p}`, `localhost:${p}`];
  };

  const getAllowedOrigins = () => {
    const p = getPort();
    const list = [
      `http://127.0.0.1:${p}`,
      `http://localhost:${p}`,
      'http://127.0.0.1:5173',
      'http://localhost:5173',
    ];
    if (process.env.WEB_DEV_ORIGIN?.trim()) {
      list.push(process.env.WEB_DEV_ORIGIN.trim());
    }
    return list;
  };

  // 1. Strict localhost security checks (Host + Origin, never CORS: *)
  app.use(createHostCheckMiddleware(getAllowedHosts));
  app.use(createOriginCheckMiddleware(getAllowedOrigins));
  app.use(express.json({ limit: '4mb' }));

  // 2. Public local fonts (used by Remotion Player & web UI)
  const fontsDir = path.join(runtime.paths.remotionDir, 'public', 'fonts');
  if (fs.existsSync(fontsDir)) {
    app.use('/fonts', express.static(fontsDir));
  }

  // 3. Health endpoint
  app.get('/health', (_req, res) => {
    const brands = runtime.ctx.brandsRepo.listAll();
    res.json({
      ok: true,
      service: 'create-social-studio',
      brandsCount: brands.length,
    });
  });

  // 4. Nonce-protected range-capable media storage route (for Remotion Player)
  //    and state-protected Google Drive OAuth2 browser callback
  app.use('/api', createStorageRouter(runtime.paths.dataDir, session));
  app.use('/api', createGoogleDriveCallbackRouter(runtime));

  // 5. All other /api/* routes require Startup Bearer Token
  const apiRouter = express.Router();
  apiRouter.use(createBearerAuthMiddleware(session.token));
  apiRouter.use(createEventsRouter(runtime, session));
  apiRouter.use(createBrandsRouter(runtime));
  apiRouter.use(createCharactersRouter(runtime));
  apiRouter.use(createEpisodesRouter(runtime, session));
  apiRouter.use(createJobsRouter(runtime));
  apiRouter.use(createFlowRouter(runtime));
  apiRouter.use(createAiRouter(runtime));
  apiRouter.use(createGoogleDriveRouter(runtime, getPort));
  apiRouter.use(createReportsRouter(runtime));
  app.use('/api', apiRouter);

  // 6. Production Web UI static serving + runtime token injection
  const webDistDir =
    options.webDistDir ?? path.resolve(runtime.paths.repoRoot, 'studio', 'web', 'dist');
  if (fs.existsSync(webDistDir)) {
    app.use(
      express.static(webDistDir, {
        index: false,
      })
    );

    const indexHtmlPath = path.join(webDistDir, 'index.html');
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || !fs.existsSync(indexHtmlPath)) {
        next();
        return;
      }
      const rawHtml = fs.readFileSync(indexHtmlPath, 'utf8');
      const injection = `<script>window.__STUDIO_SESSION__ = ${JSON.stringify({
        token: session.token,
        mediaNonce: session.mediaNonce,
      })};</script>`;
      const injected = rawHtml.includes('</head>')
        ? rawHtml.replace('</head>', `${injection}</head>`)
        : `${injection}${rawHtml}`;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(injected);
    });
  }

  // 7. Central JSON error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: 'Validation error',
        issues: err.issues,
      });
      return;
    }
    const status =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode?: number }).statusCode) || 500
        : 500;
    const message = err instanceof Error ? err.message : String(err);
    res.status(status).json({ error: message });
  });

  return { app, session };
}
