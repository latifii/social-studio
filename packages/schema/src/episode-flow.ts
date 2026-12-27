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
  targetDurationSec: z.number().int().positive().optional(),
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
  characters: z.array(z.string().min(1)).max(3).optional(),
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
  characters: z.array(z.string().min(1)).max(2).optional(),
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
  'storyboard',
  'paused_for_flow',
  'done',
  'failed',
]);

export const PipelineStateSchema = z.object({
  active: z.boolean().default(false),
  stage: PipelineStageSchema.default('idle'),
  failedStage: PipelineStageSchema.optional(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  lastError: z.string().optional(),
});

export const FlowMcpConfigSchema = z.object({
  command: z.string(),
  args: z.array(z.string()).default([]),
});

export const AiProviderModeSchema = z.enum(['api', 'agy']);
export const AgySessionStrategySchema = z.enum(['fresh', 'per-episode']);
export const AgyEffortSchema = z.enum(['', 'low', 'medium', 'high', 'xhigh', 'max']);

export const AiProviderConfigSchema = z.object({
  mode: AiProviderModeSchema.default('api'),
  agyBinaryPath: z.string().default('agy'),
  agyModel: z.string().default(''),
  agyEffort: AgyEffortSchema.default(''),
  agyTimeoutSec: z.number().int().min(30).max(900).default(300),
  useAgyForAlign: z.boolean().default(true),
  sessionStrategy: AgySessionStrategySchema.default('fresh'),
  maxTurnsPerSession: z.number().int().min(1).max(10).default(3),
  autoCleanupSessions: z.boolean().default(true),
});

export const AiProviderConfigPatchSchema = AiProviderConfigSchema.partial();

export type VisualMixPreset = z.infer<typeof VisualMixPresetSchema>;
export type VisualMix = z.infer<typeof VisualMixSchema>;
export type EpisodeBrief = z.infer<typeof EpisodeBriefSchema>;
export type SceneDecoupage = z.infer<typeof SceneDecoupageSchema>;
export type CoverSuggestion = z.infer<typeof CoverSuggestionSchema>;
export type EpisodeAudioConfig = z.infer<typeof EpisodeAudioConfigSchema>;
export type PipelineStage = z.infer<typeof PipelineStageSchema>;
export type PipelineState = z.infer<typeof PipelineStateSchema>;
export type FlowMcpConfig = z.infer<typeof FlowMcpConfigSchema>;
export type AiProviderMode = z.infer<typeof AiProviderModeSchema>;
export type AgySessionStrategy = z.infer<typeof AgySessionStrategySchema>;
export type AgyEffort = z.infer<typeof AgyEffortSchema>;
export type AiProviderConfig = z.infer<typeof AiProviderConfigSchema>;
export type AiProviderConfigPatch = z.infer<typeof AiProviderConfigPatchSchema>;
