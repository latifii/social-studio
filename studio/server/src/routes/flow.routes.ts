import { Router } from 'express';
import { FlowMcpConfigSchema } from '@studio/schema';
import { z } from 'zod';
import { StudioRuntime } from '../runtime.js';
import { asyncRoute } from './helpers.js';

export function createFlowRouter(runtime: StudioRuntime): Router {
  const router = Router();
  const { mediaGate, queue, flowMcpManager, eventBus } = runtime;

  router.get(
    '/flow/status',
    asyncRoute((_req, res) => {
      res.json(mediaGate.getFlowStatus());
    })
  );

  router.post(
    '/flow/check-connection',
    asyncRoute(async (_req, res) => {
      if (!flowMcpManager.isConfigured()) {
        res.status(400).json({
          error: 'دستور اجرای flow-mcp تنظیم نشده است. از تنظیمات flow-mcp آن را وارد کنید.',
        });
        return;
      }
      const live = await flowMcpManager.checkConnection();
      const status = mediaGate.syncFlowStatus({
        connected: live.connected,
        creditsRemaining: live.creditsRemaining ?? null,
        message: live.message,
      });
      res.json({ status });
    })
  );

  router.get(
    '/settings/flow-mcp',
    asyncRoute((_req, res) => {
      res.json(flowMcpManager.getConfig());
    })
  );

  router.put(
    '/settings/flow-mcp',
    asyncRoute(async (req, res) => {
      const parsed = FlowMcpConfigSchema.parse(req.body);
      const config = await flowMcpManager.setConfig(parsed);
      const flowStatus = mediaGate.getFlowStatus();
      eventBus.emit({ type: 'flow:updated', status: flowStatus });
      res.json({ config, flowStatus });
    })
  );

  router.post(
    '/flow/account-switched',
    asyncRoute((req, res) => {
      const body = z
        .object({
          accountLabel: z.string().min(1),
          resumeNeedsReview: z.boolean().optional(),
          creditsRemaining: z.number().nonnegative().nullable().optional(),
        })
        .parse(req.body);
      const result = mediaGate.accountSwitched(body);
      void queue.pump();
      res.json(result);
    })
  );

  router.post(
    '/flow/status-sync',
    asyncRoute((req, res) => {
      const body = z
        .object({
          connected: z.boolean(),
          creditsRemaining: z.number().nonnegative().nullable().optional(),
          message: z.string().optional(),
        })
        .parse(req.body);
      const status = mediaGate.syncFlowStatus(body);
      res.json(status);
    })
  );

  return router;
}
