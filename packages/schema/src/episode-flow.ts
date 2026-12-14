import { z } from 'zod';
import { CoverTemplateIdSchema } from './brand.js';

export const VisualMixPresetSchema = z.enum([
  'video-only',
  'video-image-motion',
  'image-motion',
  'video-motion',
  'image-only',
  'custom',
]);

export const VisualMixSchema = z
  .object({
    preset: VisualMixPresetSchema.default('video-image-motion'),
    videoCount: z.number().int().min(0).max(20),
    imageCount: z.number().int().min(0).max(20),
    motionCount: z.number().int().min(0).max(20),
  })
  .refine((v) => v.videoCount + v.imageCount + v.motionCount >= 1, {
    message: 'حداقل یک صحنه (ویدیو، عکس یا موشن‌گرافیک) باید انتخاب شود.',
  });

export const EpisodeBriefSchema = z.object({
  mode: z.enum(['ai-brief', 'manual-script']).default('ai-brief'),
  topic: z.string().min(1),
  instructions: z.string().optional(),
  manualNarration: z.string().optional(),
  sourceTexts: z
    .array(
      z.object({
        title: z.string().min(1),
        content: z.string().min(1).max(30_000),
      })
    )
    .max(5)
    .default([]),
  sourceImageKeys: z.array(z.string().min(1)).max(6).default([]),
  visualMix: VisualMixSchema,
});

export const SceneDecoupageSchema = z.object({
  setting: z.string().min(1),
  camera: z.string().min(1),
  action: z.string().min(1),
  overlayNote: z.string().optional(),
  visualPrompt: z.string().optional(),
  targetDurationSec: z.number().positive().optional(),
});

export const CoverSuggestionSchema = z.object({
  template: CoverTemplateIdSchema.optional(),
  headline: z.string().min(1),
  highlightWords: z.array(z.string()).default([]),
  badgeText: z.string().optional(),
  episodeLabel: z.string().optional(),
  rawImagePrompt: z.string().min(1),
});

export const EpisodeAudioConfigSchema = z.object({
  source: z.enum(['tts', 'human']).default('tts'),
  voice: z.string().min(1).optional(),
  tempo: z.number().min(0.75).max(1.5).optional(),
  tonePreset: z.string().optional(),
  stylePrompt: z.string().optional(),
});

export const PipelineStageSchema = z.enum([
  'idle',
  'align',
  'media_gen',
  'render_cover',
  'render_video',
  'qa',
  'package',
  'paused_for_flow',
  'done',
  'failed',
]);

export const PipelineStateSchema = z.object({
  active: z.boolean().default(false),
  stage: PipelineStageSchema.default('idle'),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  lastError: z.string().optional(),
});

export const FlowMcpConfigSchema = z.object({
  command: z.string(),
  args: z.array(z.string()).default([]),
});

export type VisualMixPreset = z.infer<typeof VisualMixPresetSchema>;
export type VisualMix = z.infer<typeof VisualMixSchema>;
export type EpisodeBrief = z.infer<typeof EpisodeBriefSchema>;
export type SceneDecoupage = z.infer<typeof SceneDecoupageSchema>;
export type CoverSuggestion = z.infer<typeof CoverSuggestionSchema>;
export type EpisodeAudioConfig = z.infer<typeof EpisodeAudioConfigSchema>;
export type PipelineStage = z.infer<typeof PipelineStageSchema>;
export type PipelineState = z.infer<typeof PipelineStateSchema>;
export type FlowMcpConfig = z.infer<typeof FlowMcpConfigSchema>;
