import { z } from 'zod';
import { BrandProfile } from './brand.js';
import { SceneDecoupageSchema, VisualMix } from './episode-flow.js';

export const ScriptSegmentSchema = z.object({
  id: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/),
  text: z.string().min(1),
  emphasis: z.array(z.string()).optional(),
});

export const SceneKindSchema = z.enum(['clip', 'still', 'kinetic-text', 'title-card']);
export const StillMotionSchema = z.enum(['kenburns-in', 'kenburns-out', 'pan', 'none']);
export const MotionGraphicVariantSchema = z.enum([
  'editorial-card',
  'stat-counter',
  'comparison-split',
  'callout-badge',
  'kinetic-slam',
  'vox-paper',
]);

export const SceneMotionGraphicSchema = z.object({
  variant: MotionGraphicVariantSchema.default('kinetic-slam'),
  subtitle: z.string().optional(),
  accentBadge: z.string().optional(),
  metricValue: z.string().optional(),
  metricLabel: z.string().optional(),
  compareLeft: z.string().optional(),
  compareRight: z.string().optional(),
});

export const ScriptSceneSchema = z
  .object({
    id: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/),
    segmentIds: z.array(z.string().min(1)).min(1),
    kind: SceneKindSchema,
    shotKey: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/).optional(),
    onScreenText: z.string().min(1).optional(),
    overlayBadge: z.string().min(1).optional(),
    motion: StillMotionSchema.optional(),
    motionGraphic: SceneMotionGraphicSchema.optional(),
    alternateLayout: z.boolean().optional(),
    decoupage: SceneDecoupageSchema.optional(),
  })
  .superRefine((scene, ctx) => {
    if ((scene.kind === 'clip' || scene.kind === 'still') && !scene.shotKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Scene "${scene.id}" of kind "${scene.kind}" requires shotKey`,
        path: ['shotKey'],
      });
    }
    if ((scene.kind === 'kinetic-text' || scene.kind === 'title-card') && !scene.onScreenText) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Scene "${scene.id}" of kind "${scene.kind}" requires onScreenText`,
        path: ['onScreenText'],
      });
    }
  });

export const ScriptSchema = z.object({
  title: z.string().min(1),
  hook: z.string().min(1),
  segments: z.array(ScriptSegmentSchema).min(1),
  scenes: z.array(ScriptSceneSchema).min(1),
  cta: z.string().min(1),
  caption: z.string().min(1),
  hashtags: z.array(z.string().min(1)),
});

export type Script = z.infer<typeof ScriptSchema>;
export type ScriptSegment = z.infer<typeof ScriptSegmentSchema>;
export type ScriptScene = z.infer<typeof ScriptSceneSchema>;
export type SceneKind = z.infer<typeof SceneKindSchema>;
export type StillMotion = z.infer<typeof StillMotionSchema>;
export type MotionGraphicVariant = z.infer<typeof MotionGraphicVariantSchema>;
export type SceneMotionGraphic = z.infer<typeof SceneMotionGraphicSchema>;

export interface ScriptValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  estimatedDurationSec: number;
}

export function validateScriptAgainstBrand(
  script: Script,
  brand: BrandProfile
): ScriptValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Segment coverage & contiguous order across scenes
  const segmentIds = script.segments.map((s) => s.id);
  const uniqueSegmentIds = new Set(segmentIds);
  if (uniqueSegmentIds.size !== segmentIds.length) {
    errors.push('Duplicate segment id found in script.segments');
  }

  const assignedOrder: string[] = [];
  const seenInScenes = new Set<string>();
  for (const scene of script.scenes) {
    for (const segId of scene.segmentIds) {
      if (!uniqueSegmentIds.has(segId)) {
        errors.push(`Scene "${scene.id}" references unknown segmentId "${segId}"`);
      }
      if (seenInScenes.has(segId)) {
        errors.push(`Segment "${segId}" is assigned to multiple scenes`);
      }
      seenInScenes.add(segId);
      assignedOrder.push(segId);
    }
  }

  for (const segId of segmentIds) {
    if (!seenInScenes.has(segId)) {
      errors.push(`Segment "${segId}" is not covered by any scene`);
    }
  }

  if (
    assignedOrder.length === segmentIds.length &&
    assignedOrder.some((id, idx) => id !== segmentIds[idx])
  ) {
    errors.push('Scene segmentIds must appear in the exact contiguous order of script.segments');
  }

  // 2. Hashtags cap
  if (script.hashtags.length > brand.contentRules.maxHashtags) {
    errors.push(
      `Too many hashtags (${script.hashtags.length} > maxHashtags ${brand.contentRules.maxHashtags})`
    );
  }

  // 3. Forbidden mentions check across segments, onScreenText, caption, hashtags
  const textBuckets: Array<{ label: string; value: string }> = [
    ...script.segments.map((s) => ({ label: `segment:${s.id}`, value: s.text })),
    ...script.scenes
      .filter((sc) => sc.onScreenText)
      .map((sc) => ({ label: `scene:${sc.id}.onScreenText`, value: sc.onScreenText! })),
    { label: 'caption', value: script.caption },
    ...script.hashtags.map((h, i) => ({ label: `hashtag[${i}]`, value: h })),
  ];

  for (const forbidden of brand.contentRules.forbiddenMentions) {
    const needle = forbidden.trim().toLowerCase();
    if (!needle) continue;
    for (const bucket of textBuckets) {
      if (bucket.value.toLowerCase().includes(needle)) {
        errors.push(`Forbidden mention "${forbidden}" found in ${bucket.label}`);
      }
    }
  }

  // 4. Hook presence check (warning if hook isn't in segment[0])
  if (script.segments[0] && !script.segments[0].text.includes(script.hook.slice(0, 12))) {
    warnings.push('Hook text does not appear to match the start of segments[0]');
  }

  // 5. Duration estimate warning (~2.4 Persian words/sec * tempo)
  const totalWords = script.segments
    .map((s) => s.text.trim().split(/\s+/).filter(Boolean).length)
    .reduce((a, b) => a + b, 0);
  const wordsPerSec = 2.4 * (brand.audio.tempo || 1);
  const estimatedDurationSec = Number((totalWords / wordsPerSec).toFixed(1));
  const target = brand.contentRules.targetDurationSec;
  if (estimatedDurationSec < target * 0.75 || estimatedDurationSec > target * 1.25) {
    warnings.push(
      `Estimated narration duration (${estimatedDurationSec}s) is outside targetDurationSec ${target}s ±25%`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    estimatedDurationSec,
  };
}

export function validateScriptAgainstVisualMix(
  script: Script,
  visualMix: VisualMix
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const videoCount = script.scenes.filter((s) => s.kind === 'clip').length;
  const imageCount = script.scenes.filter((s) => s.kind === 'still').length;
  const motionCount = script.scenes.filter(
    (s) => s.kind === 'kinetic-text' || s.kind === 'title-card'
  ).length;

  if (videoCount !== visualMix.videoCount) {
    errors.push(`Expected ${visualMix.videoCount} clip scenes, got ${videoCount}`);
  }
  if (imageCount !== visualMix.imageCount) {
    errors.push(`Expected ${visualMix.imageCount} still scenes, got ${imageCount}`);
  }
  if (motionCount !== visualMix.motionCount) {
    errors.push(`Expected ${visualMix.motionCount} motion scenes (kinetic-text/title-card), got ${motionCount}`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function renderScriptMarkdown(script: Script): string {
  const lines = [
    '<!-- خودکار؛ ویرایش نکنید -->',
    `# ${script.title}`,
    '',
    `**هوک:** ${script.hook}`,
    '',
    '## متن نریشن',
    ...script.segments.map((s) => `- **${s.id}:** ${s.text}`),
    '',
    '## صحنه‌ها',
    ...script.scenes.map(
      (sc) =>
        `- **${sc.id}** (\`${sc.kind}\`, بخش‌ها: ${sc.segmentIds.join(', ')})${sc.shotKey ? ` · شات: \`${sc.shotKey}\`` : ''}${sc.onScreenText ? ` · متن: «${sc.onScreenText}»` : ''}`
    ),
    '',
    `**CTA:** ${script.cta}`,
    '',
    '## کپشن',
    script.caption,
    '',
    script.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' '),
  ];
  return lines.join('\n') + '\n';
}
