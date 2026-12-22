import { z } from 'zod';
import type { BrandProfile, Shot } from '@studio/schema';
import type { StudioContext } from '../queue/job-queue.js';

export const credits = z.number().int().min(0).max(1_000_000);
export const memorySchema = z.object({
  preferences: z.string().trim().max(2000),
  visualStyle: z.string().trim().max(1200),
  videoRate: credits,
  imageRate: credits,
}).strict();

export function memory(ctx: StudioContext, brandId: string) {
  return ctx.settingsRepo.get<z.infer<typeof memorySchema>>('memory:' + brandId, {
    preferences: '', visualStyle: '', videoRate: 15, imageRate: 0,
  });
}

export function recent(ctx: StudioContext, brandId: string, except?: string) {
  return ctx.episodesRepo.listByBrand(brandId)
    .filter(e => e.id !== except && (e.scriptJson || e.briefJson))
    .slice(-15).map(e => ({
      title: e.title,
      topic: ctx.episodesRepo.parseBrief(e)?.topic || e.title,
      hook: ctx.episodesRepo.parseScript(e)?.hook ?? null,
    }));
}

export function withMemory(ctx: StudioContext, brandId: string, profile: BrandProfile) {
  const { preferences, visualStyle } = memory(ctx, brandId);
  const style = (base: string) => [base, visualStyle].filter(Boolean).join(', ');
  return {
    ...profile,
    tone: { ...profile.tone, style: [profile.tone.style, preferences].filter(Boolean).join('\n') },
    media: { ...profile.media, videoStylePrompt: style(profile.media.videoStylePrompt),
      coverStylePrompt: style(profile.media.coverStylePrompt) },
  };
}

export function estimateShot(shot: Shot, rates: ReturnType<typeof memory>) {
  return (shot.type === 'video' ? rates.videoRate : rates.imageRate) * (shot.variants ?? 1);
}

export class BudgetError extends Error {
  readonly statusCode = 409;
}

export function balance(ctx: StudioContext, episodeId: string, exceptJob?: string) {
  const limit = ctx.settingsRepo.get<number | null>('limit:' + episodeId, null);
  const costs = ctx.costLedgerRepo.flowCosts(episodeId);
  const spent = costs.reduce((total, c) => total + c.units, 0);
  const billed = new Set(costs.map(c => c.jobId));
  const pending = ctx.jobsRepo.list(episodeId).filter(j => j.type === 'media_gen' &&
    j.id !== exceptJob && !billed.has(j.id) && ['queued', 'running', 'needs_review'].includes(j.status));
  const reserved = pending.reduce((total, j) => total + (JSON.parse(j.payloadJson || '{}').estimate ?? 0), 0);
  const remaining = limit === null ? null : Math.max(0, limit - spent - reserved);
  return { limit, spent, reserved, remaining };
}

export function checkBudget(ctx: StudioContext, id: string, required: number, exceptJob?: string) {
  const { remaining } = balance(ctx, id, exceptJob);
  if (remaining !== null && required > remaining) {
    throw new BudgetError(`اعتبار مورد نیاز ${required} است. از سقف اپیزود فقط ${remaining} اعتبار آزاد مانده است.`);
  }
  return remaining;
}
