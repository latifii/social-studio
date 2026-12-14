import { z } from 'zod';

export const ManualMetricsSchema = z.object({
  views: z.number().int().nonnegative().optional(),
  likes: z.number().int().nonnegative().optional(),
  comments: z.number().int().nonnegative().optional(),
  shares: z.number().int().nonnegative().optional(),
  saves: z.number().int().nonnegative().optional(),
  reach: z.number().int().nonnegative().optional(),
  notes: z.string().max(1000).optional(),
  recordedAt: z.string().optional(),
});

export const PublishInfoSchema = z.object({
  publishedAt: z.string().nullable().optional(),
  postUrl: z.string().url().nullable().or(z.literal('')).optional(),
  manualMetrics: ManualMetricsSchema.nullable().optional(),
});

export type ManualMetrics = z.infer<typeof ManualMetricsSchema>;
export type PublishInfo = z.infer<typeof PublishInfoSchema>;
