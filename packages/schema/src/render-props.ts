import { chooseCaptionPosition } from './quality.js';
import { z } from 'zod';
import {
  BrandCoverSchema,
  BrandProfile,
  CaptionPositionSchema,
  CaptionControls,
  CaptionStyleSchema,
  CoverTemplateIdSchema,
  VideoFormatIdSchema,
} from './brand.js';
import {
  SceneKindSchema,
  SceneMotionGraphicSchema,
  Script,
  StillMotionSchema,
} from './script.js';

export const CoverPropsSchema = z.object({
  template: CoverTemplateIdSchema,
  headline: z.string().min(1),
  highlightWords: z.array(z.string()).optional(),
  badgeText: z.string().optional(),
  episodeLabel: z.string().optional(),
  rawImageKey: z.string().default(''),
  rawImagePrompt: z.string().optional(),
  characters: z.array(z.string().min(1)).max(2).optional(),
});

export type CoverProps = z.infer<typeof CoverPropsSchema>;

export const DynamicCoverInputPropsSchema = z.object({
  cover: CoverPropsSchema,
  brandCover: BrandCoverSchema,
  showGuides: z.boolean().optional(),
});

export type DynamicCoverInputProps = z.infer<typeof DynamicCoverInputPropsSchema>;

export const CaptionWordSchema = z.object({
  text: z.string().min(1),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  segmentId: z.string().min(1),
  emphasis: z.boolean().optional(),
  pageBreakAfter: z.boolean().optional(),
});

export type CaptionWord = z.infer<typeof CaptionWordSchema>;

export const EpisodeCaptionsSchema = z.object({
  ...CaptionControls,
  position: CaptionPositionSchema.optional(),
  style: CaptionStyleSchema.optional(),
  scenePositions: z.record(z.string().min(1), CaptionPositionSchema).optional(),
}).strict();
export type EpisodeCaptions = z.infer<typeof EpisodeCaptionsSchema>;

const FaceScanSchema = z.object({
  status: z.enum(['pending', 'done', 'failed']),
  bands: z.array(z.object({ top: z.number(), bottom: z.number() })),
});
export type FaceScan = z.infer<typeof FaceScanSchema>;

export const VideoSceneSchema = z.object({
  id: z.string().min(1),
  kind: SceneKindSchema,
  startMs: z.number().nonnegative(),
  endMs: z.number().positive(),
  assetKey: z.string().optional(),
  playbackRate: z.number().positive().optional(),
  faceScan: FaceScanSchema.optional(),
  captionPosition: CaptionPositionSchema.optional(),
  text: z.string().optional(),
  overlayBadge: z.string().optional(),
  motion: StillMotionSchema.optional(),
  motionGraphic: SceneMotionGraphicSchema.optional(),
  alternateLayout: z.boolean().optional(),
});

export type VideoScene = z.infer<typeof VideoSceneSchema>;

export const VideoPropsSchema = z.object({
  format: VideoFormatIdSchema,
  fps: z.literal(30).default(30),
  width: z.literal(1080).default(1080),
  height: z.literal(1920).default(1920),
  durationMs: z.number().positive(),
  brand: z.object({
    colors: z.record(z.string(), z.string()),
    displayFont: z.string().min(1),
    bodyFont: z.string().min(1),
    captions: z.object({
      ...CaptionControls,
      style: CaptionStyleSchema,
      position: CaptionPositionSchema,
      font: z.string().min(1),
    }),
    motionPreset: z.string().min(1),
    transitions: z.string().min(1),
    handle: z.string().min(1),
  }),
  audio: z.object({
    narrationKey: z.string().min(1),
    musicKey: z.string().optional(),
    sfx: z
      .array(
        z.object({
          key: z.string().min(1),
          atMs: z.number().nonnegative(),
          gainDb: z.number().optional(),
        })
      )
      .optional(),
    duckDb: z.number(),
  }),
  captions: z.array(CaptionWordSchema),
  scenes: z.array(VideoSceneSchema).min(1),
  showSafeZoneGuides: z.boolean().optional(),
});

export type VideoProps = z.infer<typeof VideoPropsSchema>;

export const DEFAULT_TAIL_MS = 600;
export function expectedVideoMs(narrationMs: number, tailMs = DEFAULT_TAIL_MS) {
  return Math.max(1000, Math.round(narrationMs + tailMs));
}

export function buildVideoProps(params: {
  script: Script;
  brand: BrandProfile;
  captions: CaptionWord[];
  assetMap: Record<string, string>;
  faceScans?: Record<string, FaceScan>;
  assetDurations?: Record<string, number>;
  captionSettings?: EpisodeCaptions;
  audio: VideoProps['audio'];
  narrationDurationMs: number;
  tailMs?: number;
  format?: VideoProps['format'];
  showSafeZoneGuides?: boolean;
  allowMissingAssets?: boolean;
}): VideoProps {
  const {
    script,
    brand,
    captions,
    assetMap,
    audio,
    narrationDurationMs,
    tailMs = DEFAULT_TAIL_MS,
    format = brand.formats.default,
    showSafeZoneGuides = false,
    allowMissingAssets = false,
  } = params;

  const durationMs = expectedVideoMs(narrationDurationMs, tailMs);

  // Map segmentId -> startMs of its first word
  const segmentStartMs = new Map<string, number>();
  for (const word of captions) {
    if (!segmentStartMs.has(word.segmentId)) {
      segmentStartMs.set(word.segmentId, word.startMs);
    }
  }

  // Fallback equal distribution if a segment has no aligned words
  const fallbackStepMs = narrationDurationMs / Math.max(1, script.scenes.length);

  const rawStarts = script.scenes.map((scene, idx) => {
    const firstSegId = scene.segmentIds[0];
    const ts = segmentStartMs.get(firstSegId);
    if (idx === 0) return 0;
    return ts !== undefined ? Math.round(ts) : Math.round(idx * fallbackStepMs);
  });

  const captionStyle = { ...brand.video.captions, ...params.captionSettings };
  const scenes: VideoScene[] = script.scenes.map((scene, idx) => {
    const startMs = rawStarts[idx];
    const nextStart = idx < script.scenes.length - 1 ? rawStarts[idx + 1] : durationMs;
    const endMs = Math.max(startMs + 100, nextStart);
    const assetKey = scene.shotKey ? assetMap[scene.shotKey] : undefined;
    const clipMs = scene.kind === 'clip' && scene.shotKey
      ? params.assetDurations?.[scene.shotKey] : undefined;
    // A corrected speech boundary may extend beyond the original muted clip.
    const sceneMs = endMs - startMs;
    if ((scene.kind === 'clip' || scene.kind === 'still') && !assetKey && !allowMissingAssets) {
      throw new Error(`Missing asset in assetMap for shotKey "${scene.shotKey}" (scene "${scene.id}")`);
    }
    const faceScan = scene.shotKey ? params.faceScans?.[scene.shotKey] : undefined;
    const overlayBadge = scene.overlayBadge ?? scene.decoupage?.overlayNote;
    const automatic = faceScan?.bands.length
      ? chooseCaptionPosition({ kind: scene.kind, faceScan, overlayBadge }, captionStyle, format === 'ListicleReel')
      : undefined;
    return {
      id: scene.id,
      kind: scene.kind,
      startMs,
      endMs,
      assetKey,
      ...(clipMs && clipMs < sceneMs ? { playbackRate: clipMs / sceneMs } : {}),
      faceScan,
      captionPosition: params.captionSettings?.scenePositions?.[scene.id] ?? automatic,
      text: scene.onScreenText,
      overlayBadge,
      motion: scene.motion,
      motionGraphic: scene.motionGraphic,
      alternateLayout: scene.alternateLayout,
    };
  });

  return VideoPropsSchema.parse({
    format,
    fps: 30,
    width: 1080,
    height: 1920,
    durationMs,
    brand: {
      colors: { ...brand.cover.colors },
      displayFont: brand.cover.displayFont,
      bodyFont: brand.cover.bodyFont,
      captions: captionStyle,
      motionPreset: brand.video.motionPreset,
      transitions: brand.video.transitions,
      handle: brand.identity.handle,
    },
    audio,
    captions,
    scenes,
    showSafeZoneGuides,
  });
}
