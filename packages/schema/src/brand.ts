import { z } from 'zod';
import { hashCanonical } from './hash.js';

export const AsciiSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9-]+$/, 'Slug must contain only lowercase ASCII letters, digits, or hyphens');

export const CoverTemplateIdSchema = z.enum([
  'paper-torn',
  'dark-editorial',
  'magazine-frame',
  'bold-poster',
]);

export const VideoFormatIdSchema = z.enum(['ExplainerReel', 'ListicleReel']);

export const CaptionStyleSchema = z.enum(['word-highlight', 'pill', 'minimal', 'outline', 'paper', 'yellow', 'marker', 'cinema']);
export const CaptionControls = {
  fontSize: z.number().int().min(28).max(72).optional(),
  motion: z.enum(['none', 'fade', 'bounce']).optional(),
  lowerOffset: z.number().int().min(-160).max(480).optional(),
};
export const CaptionPositionSchema = z.enum(['lower-third', 'center', 'upper-third']);

export const BrandCoverSchema = z.object({
  template: CoverTemplateIdSchema,
  displayFont: z.string().min(1),
  bodyFont: z.string().min(1),
  brandFooter: z.string().min(1),
  colors: z.object({
    background: z.string().min(1),
    ink: z.string().min(1),
    badgeBg: z.string().min(1),
    badgeText: z.string().min(1),
    accentPrimary: z.string().min(1),
    accentSecondary: z.string().min(1),
  }),
  layout: z.object({
    headlineTop: z.number().nonnegative(),
    headlineToBadgeGap: z.number().nonnegative(),
  }),
});

export const BrandProfileSchema = z.object({
  slug: AsciiSlugSchema,
  extends: z.string().optional(),
  identity: z.object({
    name: z.string().min(1),
    handle: z.string().min(1),
    language: z.string().default('fa'),
    niche: z.string().min(1),
  }),
  contentRules: z.object({
    targetDurationSec: z.number().positive(),
    hookMaxSec: z.number().positive(),
    cutIntervalSec: z.tuple([z.number().positive(), z.number().positive()]),
    forbiddenMentions: z.array(z.string()).default([]),
    ctaStyle: z.string().min(1),
    maxHashtags: z.number().int().positive().default(8),
  }),
  tone: z.object({
    style: z.string().min(1),
  }),
  formats: z.object({
    allowed: z.array(VideoFormatIdSchema).min(1),
    default: VideoFormatIdSchema,
  }),
  cover: BrandCoverSchema,
  video: z.object({
    captions: z.object({
      ...CaptionControls,
      style: CaptionStyleSchema,
      position: CaptionPositionSchema,
      font: z.string().min(1),
    }),
    motionPreset: z.string().min(1),
    transitions: z.string().min(1),
    music: z.object({
      style: z.string().min(1),
      duckDb: z.number(),
    }),
  }),
  audio: z.object({
    source: z.enum(['tts', 'human']).default('tts'),
    ttsModel: z.string().min(1),
    voice: z.string().min(1),
    tempo: z.number().positive().default(1.0),
    stylePrompt: z.string().default(''),
    pronunciation: z.record(z.string(), z.string()).default({}),
    loudnessLufs: z.number().default(-14),
  }),
  media: z.object({
    imageProvider: z.string().default('flow-mcp'),
    videoProvider: z.string().default('flow-mcp'),
    preferredVideoModel: z.string().default('default'),
    preferredImageModel: z.string().default('default'),
    videoResolution: z.enum(['360p', '720p']).default('720p'),
    maxCreditsPerScene: z.number().int().positive().nullable().default(null),
    fallbackProvider: z.string().nullable().default(null),
    videoStylePrompt: z.string().min(1),
    coverStylePrompt: z.string().min(1),
    referenceAssetKeys: z.array(z.string()).default([]),
  }),
  examples: z
    .object({
      approvedEpisodeSlugs: z.array(z.string()).default([]),
    })
    .default({ approvedEpisodeSlugs: [] }),
});

export type BrandProfile = z.infer<typeof BrandProfileSchema>;
export type BrandCover = z.infer<typeof BrandCoverSchema>;
export type CoverTemplateId = z.infer<typeof CoverTemplateIdSchema>;
export type VideoFormatId = z.infer<typeof VideoFormatIdSchema>;

export const BrandPresetSchema = BrandProfileSchema.omit({
  slug: true,
  extends: true,
  identity: true,
}).partial();

export const BrandProfileSourceSchema = z
  .object({
    slug: AsciiSlugSchema,
    extends: z.string().optional(),
  })
  .passthrough();

export type BrandProfileSource = z.infer<typeof BrandProfileSourceSchema>;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Deep merges override onto base. Arrays and primitives in override replace base values.
 */
export function deepMerge<T extends Record<string, unknown>>(
  base: T,
  override: Record<string, unknown>
): T {
  const result: Record<string, unknown> = { ...base };
  for (const [key, val] of Object.entries(override)) {
    if (val === undefined) continue;
    const existing = result[key];
    if (isPlainObject(existing) && isPlainObject(val)) {
      result[key] = deepMerge(existing, val);
    } else {
      result[key] = val;
    }
  }
  return result as T;
}

export type PresetLoader = (presetName: string) => Record<string, unknown>;

/**
 * Resolves `extends: "preset:<name>"` against preset JSON and validates the resulting BrandProfile.
 */
export function resolveBrandProfile(
  source: BrandProfileSource,
  loadPreset?: PresetLoader
): { resolved: BrandProfile; presetHash: string | null } {
  let merged: Record<string, unknown> = source;
  let presetHash: string | null = null;

  if (source.extends) {
    if (!source.extends.startsWith('preset:')) {
      throw new Error(`Unsupported extends value "${source.extends}". Expected "preset:<name>".`);
    }
    if (!loadPreset) {
      throw new Error(`Brand "${source.slug}" uses extends "${source.extends}", but no preset loader was provided.`);
    }
    const presetName = source.extends.slice('preset:'.length);
    const presetObj = loadPreset(presetName);
    presetHash = hashCanonical(presetObj);
    merged = deepMerge(presetObj, source);
  }

  const resolved = BrandProfileSchema.parse(merged);
  return { resolved, presetHash };
}

export function renderBrandMarkdown(profile: BrandProfile, versionNumber: number): string {
  const lines = [
    '<!-- خودکار؛ ویرایش نکنید -->',
    `# ${profile.identity.name} (${profile.identity.handle})`,
    '',
    `- **اسلاگ:** \`${profile.slug}\``,
    `- **نسخه:** \`v${versionNumber}\``,
    `- **زبان:** \`${profile.identity.language}\``,
    `- **حوزه:** ${profile.identity.niche}`,
    `- **لحن:** ${profile.tone.style}`,
    `- **فرمت پیش‌فرض:** \`${profile.formats.default}\``,
    `- **قالب کاور:** \`${profile.cover.template}\` (فونت تیتر: ${profile.cover.displayFont} / متن: ${profile.cover.bodyFont})`,
    `- **صدا:** \`${profile.audio.ttsModel}\` · گوینده: \`${profile.audio.voice}\` · سرعت: \`${profile.audio.tempo}\` · بلندی: \`${profile.audio.loudnessLufs} LUFS\``,
    `- **مدیا:** تصویر \`${profile.media.imageProvider}\` / ویدیو \`${profile.media.videoProvider}\` / سقف کردیت هر صحنه: ${profile.media.maxCreditsPerScene ?? 'بدون سقف'}`,
    '',
    '## قوانین محتوا',
    `- مدت هدف: ${profile.contentRules.targetDurationSec} ثانیه (هوک حداکثر ${profile.contentRules.hookMaxSec} ثانیه)`,
    `- ریتم کات: ${profile.contentRules.cutIntervalSec[0]} تا ${profile.contentRules.cutIntervalSec[1]} ثانیه`,
    `- عبارت‌های ممنوعه: ${profile.contentRules.forbiddenMentions.length ? profile.contentRules.forbiddenMentions.join('، ') : 'ندارد'}`,
    `- حداکثر هشتگ: ${profile.contentRules.maxHashtags}`,
  ];
  return lines.join('\n') + '\n';
}
