import { z } from 'zod';
import { BrandProfile } from './brand.js';

export const ShotSchema = z
  .object({
    shotKey: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/),
    type: z.enum(['video', 'image']),
    prompt: z.string().min(1),
    aspectRatio: z.literal('9:16').default('9:16'),
    durationSec: z.number().int().min(3).max(15).optional(),
    model: z.string().min(1).optional(),
    referenceAssetKeys: z.array(z.string()).max(3).optional(),
    chainFromShotKey: z.string().min(1).optional(),
    variants: z.number().int().min(1).max(4).optional(),
    maxCredits: z.number().int().positive().nullable().optional(),
  })
  .superRefine((shot, ctx) => {
    if (shot.type === 'image' && shot.durationSec !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'durationSec is only valid for video shots',
        path: ['durationSec'],
      });
    }
  });

export type Shot = z.infer<typeof ShotSchema>;

export const ShotsListSchema = z.array(ShotSchema).min(1);

export const UNLIMITED_FLOW_CREDITS = 1_000_000;

/**
 * Resolves effective max_credits passed to flow_generate:
 * Shot.maxCredits ?? brand.media.maxCreditsPerScene ?? 1_000_000 (bypasses flow-mcp's default 25 cap).
 */
export function resolveEffectiveMaxCredits(shot: Shot, brand: BrandProfile): number {
  return shot.maxCredits ?? brand.media.maxCreditsPerScene ?? UNLIMITED_FLOW_CREDITS;
}
