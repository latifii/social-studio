import type { Shot } from '@studio/schema';
import type { StudioContext } from '../queue/job-queue.js';

export class BoardError extends Error {
  readonly statusCode = 409;
}

export function shotControl(ctx: StudioContext, id: string, key: string) {
  const name = `storyboard:${id}:${key}`;
  const value = ctx.settingsRepo.get<{ locked?: boolean; prompt?: string }>(name, {});
  return {
    ...value,
    save: (patch: typeof value) => ctx.settingsRepo.set(name, { ...value, ...patch }),
  };
}

export function assertEditable(ctx: StudioContext, id: string, key: string, unlocking = false) {
  const ep = ctx.episodesRepo.getById(id);
  if (!ep) throw new BoardError('اپیزود یافت نشد.');
  if (ctx.episodesRepo.parsePipelineState(ep).active ||
      ctx.jobsRepo.list(id).some(j => ['running', 'queued', 'needs_review'].includes(j.status))) {
    throw new BoardError('ابتدا پردازش فعال را متوقف یا تکمیل کنید.');
  }
  if (!unlocking && shotControl(ctx, id, key).locked) throw new BoardError('ابتدا قفل شات را باز کنید.');
  const shots: Shot[] = JSON.parse(ep.shotsJson || '[]');
  return { shots, shot: shots.find(s => s.shotKey === key) };
}

export function markReview(ctx: StudioContext, id: string, key: string) {
  ctx.stepsRepo.markDependentStepsStale(id, key === 'cover' ? ['cover', 'package'] : ['video', 'package']);
  ctx.episodesRepo.updatePipelineState(id, { active: false, stage: 'storyboard' });
  ctx.eventBus?.emit({ type: 'episode:updated', episodeId: id, step: 'assets' });
}

export function boardData(ctx: StudioContext, id: string, shots: Shot[], url: (key: string) => string) {
  const history = ctx.artifactsRepo.assetHistory(id);
  const costs = ctx.costLedgerRepo.flowCosts(id);
  const jobs = ctx.jobsRepo.list(id).filter(j => j.type === 'media_gen');
  return shots.map(shot => {
    const { locked } = shotControl(ctx, id, shot.shotKey);
    const ids = new Set(jobs.filter(j => JSON.parse(j.payloadJson || '{}').shot?.shotKey === shot.shotKey).map(j => j.id));
    const credits = costs.reduce((sum, c) => sum + (c.jobId && ids.has(c.jobId) ? c.units : 0), 0);
    const versions = history.filter(a => a.shotKey === shot.shotKey && ctx.storage.exists(a.storageKey))
      .map(a => ({ id: a.id, current: a.isCurrent, createdAt: a.createdAt, mime: a.mimeType,
        url: url(a.storageKey), credits: costs.find(c => c.jobId && c.jobId === a.jobId)?.units ?? 0 }));
    return { ...shot, locked: !!locked, credits, versions };
  });
}
