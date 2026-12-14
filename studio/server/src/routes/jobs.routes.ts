import { Router } from 'express';
import { z } from 'zod';
import { StudioRuntime } from '../runtime.js';
import { asyncRoute, getParamString } from './helpers.js';

export function createJobsRouter(runtime: StudioRuntime): Router {
  const router = Router();
  const { ctx, queue, mediaGate } = runtime;

  router.get(
    '/jobs',
    asyncRoute((req, res) => {
      const episodeId = typeof req.query.episodeId === 'string' ? req.query.episodeId : undefined;
      res.json({ jobs: ctx.jobsRepo.list(episodeId) });
    })
  );

  router.get(
    '/jobs/:jobId',
    asyncRoute((req, res) => {
      const jobId = getParamString(req.params.jobId);
      const job = ctx.jobsRepo.getById(jobId);
      if (!job) {
        res.status(404).json({ error: `Job "${jobId}" not found` });
        return;
      }
      res.json({ job });
    })
  );

  router.post(
    '/jobs/:jobId/cancel',
    asyncRoute((req, res) => {
      const jobId = getParamString(req.params.jobId);
      const job = queue.cancelJob(jobId);
      if (!job) {
        res.status(404).json({ error: `Job "${jobId}" not found` });
        return;
      }
      res.json({ job });
    })
  );

  router.post(
    '/jobs/:jobId/register-media',
    asyncRoute(async (req, res) => {
      const jobId = getParamString(req.params.jobId);
      const body = z
        .object({
          filePath: z.string().min(1),
          externalJobId: z.string().optional(),
          creditsSpent: z.number().nonnegative().optional(),
          accountLabel: z.string().optional(),
        })
        .parse(req.body);
      const result = await mediaGate.registerMedia(jobId, body);
      res.json(result);
    })
  );

  router.post(
    '/jobs/:jobId/report-review',
    asyncRoute((req, res) => {
      const jobId = getParamString(req.params.jobId);
      const body = z
        .object({
          reason: z.string().min(1),
          outOfCredits: z.boolean().optional(),
          externalJobId: z.string().optional(),
        })
        .parse(req.body);
      const result = mediaGate.reportMediaReview(jobId, body);
      res.json(result);
    })
  );

  return router;
}
