import { Router } from 'express';
import { z } from 'zod';
import { StudioRuntime } from '../runtime.js';
import { asyncRoute } from './helpers.js';

export function createAiRouter(runtime: StudioRuntime): Router {
  const router = Router();
  const { aiProviderManager, eventBus } = runtime;

  router.get(
    '/ai/status',
    asyncRoute(async (_req, res) => {
      const status = await aiProviderManager.getStatus({ checkLive: false });
      res.json(status);
    })
  );

  router.post(
    '/ai/check-connection',
    asyncRoute(async (_req, res) => {
      const status = await aiProviderManager.getStatus({ checkLive: true });
      eventBus.emit({ type: 'ai:updated', status });
      res.json({ status });
    })
  );

  router.put(
    '/settings/ai-provider',
    asyncRoute(async (req, res) => {
      const config = aiProviderManager.updateConfig(req.body);
      const status = await aiProviderManager.getStatus({ checkLive: false });
      eventBus.emit({ type: 'ai:updated', status });
      res.json({ config, status });
    })
  );

  router.post(
    '/ai/sessions/reset',
    asyncRoute(async (req, res) => {
      const body = z
        .object({ episodeId: z.string().min(1).optional() })
        .parse(req.body ?? {});
      const result = await aiProviderManager.resetSessions(body.episodeId);
      const status = await aiProviderManager.getStatus({ checkLive: false });
      eventBus.emit({ type: 'ai:updated', status });
      res.json({ cleanedCount: result.cleanedCount, status });
    })
  );

  return router;
}
