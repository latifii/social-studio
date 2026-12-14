import { Router } from 'express';
import { StudioRuntime } from '../runtime.js';
import { asyncRoute } from './helpers.js';

export function createReportsRouter(runtime: StudioRuntime): Router {
  const router = Router();
  const { ctx } = runtime;

  router.get(
    '/reports/costs',
    asyncRoute((req, res) => {
      const brandSlug = typeof req.query.brandSlug === 'string' && req.query.brandSlug.trim()
        ? req.query.brandSlug.trim()
        : undefined;
      const rawDays = typeof req.query.days === 'string' ? Number(req.query.days) : undefined;
      const days = rawDays && Number.isFinite(rawDays) && rawDays > 0 ? rawDays : undefined;

      const report = ctx.costLedgerRepo.getCostReport({ brandSlug, days });
      res.json(report);
    })
  );

  return router;
}
