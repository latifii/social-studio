import {
  BrandProfile,
  CharacterSuggestion,
  CharacterSuggestionSchema,
  CoverProps,
  CoverSuggestion,
  CoverSuggestionSchema,
  EpisodeBrief,
  Script,
  ScriptSchema,
  VisualMix,
  validateScriptAgainstBrand,
  validateScriptAgainstVisualMix,
} from '@studio/schema';
import type { AgyTokenUsage } from './agy-cli.js';
import { resolveGeminiApiKey } from './tts.js';

export const DEFAULT_SCRIPT_MODEL = 'gemini-3.8-flash';

export interface ScriptGenSourceImage {
  mimeType: string;
  dataBase64: string;
  label?: string;
  filePath?: string;
}

export interface PreviousEpisodeSummary {
  topic?: string;
  title: string;
  hook?: string | null;
}

export interface ExistingCharacterContext {
  name: string;
  flowAssetTitle: string;
  description?: string;
}

export interface ScriptGenResult {
  script: Script;
  coverSuggestion: CoverSuggestion;
  characterSuggestions?: CharacterSuggestion[];
  warnings: string[];
  estimatedDurationSec: number;
  repaired: boolean;
  provider?: 'gemini-api' | 'agy-cli';
  conversationId?: string;
  usage?: AgyTokenUsage;
}

export interface ScriptGenerateParams {
  episodeId?: string;
  brand: BrandProfile;
  brief: EpisodeBrief;
  previousEpisodes?: PreviousEpisodeSummary[];
  existingCharacters?: ExistingCharacterContext[];
  sourceImages?: ScriptGenSourceImage[];
}

export interface ScriptReviseParams {
  previousEpisodes?: PreviousEpisodeSummary[];
  episodeId?: string;
  brand: BrandProfile;
  currentScript: Script;
  currentCoverSuggestion?: CoverSuggestion | null;
  existingCharacters?: ExistingCharacterContext[];
  visualMix: VisualMix;
  feedback: string;
}

export interface CoverRedesignParams {
  episodeId?: string;
  brand: BrandProfile;
  episodeTitle: string;
  script?: Script | null;
  currentCover: CoverProps;
  existingCharacters?: ExistingCharacterContext[];
  instructions: string;
  redesignText: boolean;
}

export interface CoverRedesignResult {
  coverSuggestion: CoverSuggestion;
  provider?: 'gemini-api' | 'agy-cli';
  conversationId?: string;
  usage?: AgyTokenUsage;
}

export interface ScriptGeneratorLike {
  generateFromBrief(params: ScriptGenerateParams): Promise<ScriptGenResult>;
  decoupageFromManualNarration(params: ScriptGenerateParams): Promise<ScriptGenResult>;
  reviseScript(params: ScriptReviseParams): Promise<ScriptGenResult>;
  redesignCover?(params: CoverRedesignParams): Promise<CoverRedesignResult>;
}

export interface GeminiScriptGeneratorOptions {
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

export function extractJsonObject(raw: string): string {
  const cleaned = stripJsonFences(raw);
  try {
    JSON.parse(cleaned);
    return cleaned;
  } catch {
    // Fall through to extracting the outermost JSON object
  }

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    const slice = cleaned.slice(start, end + 1);
    return slice;
  }
  return cleaned;
}

function formatBrandContext(brand: BrandProfile, previousEpisodes: PreviousEpisodeSummary[]): string {
  const prevLines =
    previousEpisodes.length > 0
      ? previousEpisodes
          .slice(-15)
          .map((ep, idx) => `${idx + 1}. ${ep.title}${ep.topic && ep.topic !== ep.title ? ' — ' + ep.topic : ''}${ep.hook ? ` — هوک: ${ep.hook}` : ''}`)
          .join('\n')
      : 'ندارد';

  return [
    `Brand Name: ${brand.identity.name} (${brand.identity.handle})`,
    `Language: ${brand.identity.language}`,
    `Niche: ${brand.identity.niche}`,
    `Tone: ${brand.tone.style}`,
    `Default Format: ${brand.formats.default}`,
    `Target Duration: ${brand.contentRules.targetDurationSec}s (Hook max: ${brand.contentRules.hookMaxSec}s, Cut interval: ${brand.contentRules.cutIntervalSec[0]}-${brand.contentRules.cutIntervalSec[1]}s)`,
    `CTA Style: ${brand.contentRules.ctaStyle}`,
    `Max Hashtags: ${brand.contentRules.maxHashtags}`,
    `Forbidden Mentions (NEVER appear in narration, onScreenText, caption, or hashtags): ${
      brand.contentRules.forbiddenMentions.length > 0
        ? brand.contentRules.forbiddenMentions.join(', ')
        : 'None'
    }`,
    `Video Style Prompt: ${brand.media.videoStylePrompt}`,
    `Cover Template: ${brand.cover.template}`,
    `Cover Style Prompt: ${brand.media.coverStylePrompt}`,
    `Previous Episodes (DO NOT repeat these topics/hooks):\n${prevLines}`,
  ].join('\n');
}

function formatVisualMixInstructions(visualMix: VisualMix): string {
  const total = visualMix.videoCount + visualMix.imageCount + visualMix.motionCount;
  return [
    `REQUIRED SCENE COUNTS (EXACT — MUST MATCH 100%):`,
    `- Total scenes: ${total}`,
    `- Scenes with kind="clip" (AI video): EXACTLY ${visualMix.videoCount} (each MUST have shotKey like "shot-01", decoupage with visualPrompt in English with NO on-screen text)`,
    `- Scenes with kind="still" (AI image + KenBurns): EXACTLY ${visualMix.imageCount} (each MUST have shotKey like "shot-02", motion="kenburns-in"|"kenburns-out"|"pan"|"none", decoupage with visualPrompt in English with NO on-screen text)`,
    `- Scenes with kind="kinetic-text" or kind="title-card" (Remotion motion graphics): EXACTLY ${visualMix.motionCount} (each MUST have short Persian onScreenText, NO shotKey)`,
    `- Every segment in script.segments MUST be assigned once in contiguous exact order across script.scenes[].segmentIds.`,
  ].join('\n');
}

function formatExistingCharacters(chars: ExistingCharacterContext[] = []): string {
  if (chars.length === 0) return 'None yet (you may propose 1-2 characters in characterSuggestions if helpful, or 0 if purely conceptual).';
  return chars
    .map((c) => `- ${c.flowAssetTitle} (${c.name})${c.description ? `: ${c.description}` : ''}`)
    .join('\n');
}

const CREATIVE_DIRECTION_RULES = [
  '=== CHARACTER CASTING DISCIPLINE (CRITICAL — DO NOT PUT ALL CHARACTERS IN EVERY SCENE) ===',
  '- Every clip/still scene MUST explicitly set decoupage.characters to an array of flowAssetTitle slugs (e.g. [], ["char_sara"], or ["char_sara", "char_ali"]).',
  '- NEVER force all characters into every scene! Overusing characters makes the reel repetitive and amateurish.',
  '- Target balanced visual variety across clip/still scenes:',
  '  * ~35-50% of scenes: 0 characters (decoupage.characters: []) — pure visual metaphors, macro object inserts, hands-only demos, architectural/environmental storytelling, abstract symbolism, POV shots.',
  '  * ~35-50% of scenes: 1 character (decoupage.characters: ["char_slug"]) — solo close-up reaction, over-the-shoulder contemplation, silhouette, or single-subject demonstration.',
  '  * At most 1-2 scenes in the whole reel: 2 characters together — ONLY when direct interaction/dialogue/contrast between two people is essential to the story.',
  '- coverSuggestion.characters MUST also be explicit: usually [] (iconic visual metaphor) or 1 character — almost never 2.',
  '- In decoupage.visualPrompt, describe ONLY the characters listed in decoupage.characters (if [], describe NO recurring character).',
  '',
  '=== CINEMATOGRAPHY, CAMERA & ART DIRECTION (PRO LEVEL) ===',
  '- Treat every scene like a distinct film frame from an award-winning director. NEVER repeat the same shot scale, angle, or location in two consecutive scenes.',
  '- Vary shot scale deliberately: Extreme Close-Up (macro texture/object), Tight Close-Up (eyes/hands), Medium Shot, Over-the-Shoulder, Low-Angle Hero, Top-Down / Bird’s-Eye flatlay, Wide Establishing, Dutch Tilt for tension, or Subjective POV.',
  '- Specify explicit camera direction & motion in both Persian decoupage.camera and English decoupage.visualPrompt: slow dolly-in, lateral tracking left-to-right, whip-pan reveal, crane/pedestal rise, rack-focus from foreground prop to subject, subtle handheld intimacy.',
  '- Build rich environmental storytelling & lighting contrast per scene: warm tungsten vs cool cyan shadows, dramatic rim light, chiaroscuro window blinds, rain-streaked reflections, shallow f/1.8 bokeh, foreground framing elements, tactile materials (paper, glass, brushed metal, water, wood).',
  '- Prefer clever visual metaphors over literal talking heads.',
  '',
  '=== MOTION GRAPHICS & OVERLAY DIRECTION ===',
  '- For kinetic-text and title-card scenes, populate scene.motionGraphic with the best variant for the beat:',
  '  * "vox-paper": editorial documentary card with torn-paper/halftone energy, badge + bold headline + subtitle.',
  '  * "comparison-split": two-column before/after or Option A vs Option B visual showdown (fill compareLeft & compareRight!).',
  '  * "stat-counter": big animated number/price/percentage pop (fill metricValue & metricLabel!).',
  '  * "kinetic-slam": high-impact staggered word-by-word masked reveal with accent highlight.',
  '  * "editorial-card": sleek glass/editorial card with accent rule, badge, headline, and subtitle.',
  '- For 2-4 key clip/still scenes (not every scene — keep restraint!), add a concise 2-4 word Persian overlayBadge (e.g. "تلهٔ مقایسه", "۱۵ میلیون ← ۲ میلیون", "قانون طلایی") so Remotion renders a sleek animated callout pill over the footage.',
].join('\n');

const OUTPUT_JSON_SCHEMA_DOC = `{
  "script": {
    "title": "عنوان کوتاه فارسی",
    "hook": "جمله هوک ۳ ثانیه اول (در segment اول بیاید)",
    "segments": [
      { "id": "s01", "text": "متن گفتار فارسی", "emphasis": ["کلمه مهم"] }
    ],
    "scenes": [
      {
        "id": "sc01",
        "segmentIds": ["s01"],
        "kind": "clip | still | kinetic-text | title-card",
        "shotKey": "shot-01 (فقط برای clip و still)",
        "onScreenText": "متن کوتاه فارسی روی تصویر (فقط برای kinetic-text و title-card)",
        "overlayBadge": "برچسب موشن کوتاه ۲ تا ۴ کلمه‌ای فارسی روی ویدیو/عکس (اختیاری؛ فقط برای ۲ تا ۴ سکانس کلیدی)",
        "motion": "kenburns-in | kenburns-out | pan | none (فقط برای still)",
        "motionGraphic": {
          "variant": "vox-paper | comparison-split | stat-counter | kinetic-slam | editorial-card | callout-badge (برای kinetic-text و title-card)",
          "accentBadge": "تگ کوتاه بالای کارت (اختیاری)",
          "subtitle": "زیرتیتر کوتاه توضیحی فارسی (اختیاری)",
          "metricValue": "عدد/درصد برجسته مثل ۸۵٪ یا ۱۵ میلیون (برای stat-counter)",
          "metricLabel": "برچسب عدد (برای stat-counter)",
          "compareLeft": "گزینه اول مثل کت ۱۵ میلیونی (برای comparison-split)",
          "compareRight": "گزینه دوم مثل کمربند ۲ میلیونی (برای comparison-split)"
        },
        "decoupage": {
          "setting": "لوکیشن، نورپردازی و فضاسازی دقیق صحنه به فارسی",
          "camera": "نما، زاویه، لنز و جهت حرکت دوربین به فارسی (مثلاً: کلوزآپ ماکرو از بالا با حرکت دالی‌آرام به جلو)",
          "action": "رخداد بصری و استعاره تصویری دقیق به فارسی",
          "characters": ["flowAssetTitle کاراکترهای حاضر در این صحنه؛ برای صحنه‌های بدون کاراکتر حتماً [] بگذارید"],
          "overlayNote": "توضیح اختیاری گرافیک/متن روی صحنه",
          "visualPrompt": "Award-winning cinematic English prompt for Flow AI video/image generation: specify exact shot scale & camera angle/direction (e.g. macro top-down, low-angle dolly-in, over-the-shoulder rack focus), rich environment & foreground depth, dramatic lighting & color palette, tactile textures, and ONLY the characters listed in decoupage.characters (if [], NO recurring character). NO text, NO captions, NO words on screen (required for clip/still)",
          "targetDurationSec": 4
        }
      }
    ],
    "cta": "دعوت به اقدام فارسی",
    "caption": "کپشن کامل اینستاگرام به فارسی",
    "hashtags": ["#تگ۱", "#تگ۲"]
  },
  "coverSuggestion": {
    "template": "paper-torn | dark-editorial | magazine-frame | bold-poster",
    "headline": "تیتر ۲ خطی کنجکاوی‌برانگیز فارسی\\nبا خط دوم",
    "highlightWords": ["کلمه۱"],
    "badgeText": "برچسب کوتاه نشان",
    "episodeLabel": "قسمت جدید",
    "characters": ["خالی [] یا حداکثر ۱ کاراکتر در صورت نیاز"],
    "rawImagePrompt": "English prompt for 9:16 raw cover image, iconic visual metaphor or single expressive subject, clean uncluttered upper 42% space for typography, NO text, NO letters, NO words"
  },
  "characterSuggestions": [
    {
      "name": "نام کاراکتر به فارسی (مثلاً راوی یا سارا)",
      "flowAssetTitle": "ascii_slug_like_char_sara",
      "description": "Detailed English visual description of face, age, hair, expression, style for consistent AI generation",
      "defaultOutfit": "English outfit description (e.g. charcoal linen blazer over white t-shirt)",
      "scope": "episode | brand"
    }
  ]
}`;

export const SCRIPT_GEN_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['script', 'coverSuggestion'],
  properties: {
    script: {
      type: 'object',
      required: ['title', 'hook', 'segments', 'scenes', 'cta', 'caption', 'hashtags'],
      properties: {
        title: { type: 'string' },
        hook: { type: 'string' },
        segments: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'text'],
            properties: {
              id: { type: 'string' },
              text: { type: 'string' },
              emphasis: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        scenes: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'segmentIds', 'kind'],
            properties: {
              id: { type: 'string' },
              segmentIds: { type: 'array', items: { type: 'string' } },
              kind: { type: 'string', enum: ['clip', 'still', 'kinetic-text', 'title-card'] },
              shotKey: { type: 'string' },
              onScreenText: { type: 'string' },
              overlayBadge: { type: 'string' },
              motion: { type: 'string', enum: ['kenburns-in', 'kenburns-out', 'pan', 'none'] },
              motionGraphic: {
                type: 'object',
                properties: {
                  variant: {
                    type: 'string',
                    enum: [
                      'editorial-card',
                      'stat-counter',
                      'comparison-split',
                      'callout-badge',
                      'kinetic-slam',
                      'vox-paper',
                    ],
                  },
                  subtitle: { type: 'string' },
                  accentBadge: { type: 'string' },
                  metricValue: { type: 'string' },
                  metricLabel: { type: 'string' },
                  compareLeft: { type: 'string' },
                  compareRight: { type: 'string' },
                },
              },
              decoupage: {
                type: 'object',
                required: ['setting', 'camera', 'action'],
                properties: {
                  setting: { type: 'string' },
                  camera: { type: 'string' },
                  action: { type: 'string' },
                  characters: { type: 'array', items: { type: 'string' } },
                  overlayNote: { type: 'string' },
                  visualPrompt: { type: 'string' },
                  targetDurationSec: { type: 'number' },
                },
              },
            },
          },
        },
        cta: { type: 'string' },
        caption: { type: 'string' },
        hashtags: { type: 'array', items: { type: 'string' } },
      },
    },
    coverSuggestion: {
      type: 'object',
      required: ['headline', 'rawImagePrompt'],
      properties: {
        template: {
          type: 'string',
          enum: ['paper-torn', 'dark-editorial', 'magazine-frame', 'bold-poster'],
        },
        headline: { type: 'string' },
        highlightWords: { type: 'array', items: { type: 'string' } },
        badgeText: { type: 'string' },
        episodeLabel: { type: 'string' },
        characters: { type: 'array', items: { type: 'string' } },
        rawImagePrompt: { type: 'string' },
      },
    },
    characterSuggestions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'flowAssetTitle', 'description'],
        properties: {
          name: { type: 'string' },
          flowAssetTitle: { type: 'string' },
          description: { type: 'string' },
          defaultOutfit: { type: 'string' },
          scope: { type: 'string', enum: ['brand', 'episode'] },
        },
      },
    },
  },
};

export type ScriptCandidateValidation =
  | {
      ok: true;
      script: Script;
      coverSuggestion: CoverSuggestion;
      characterSuggestions: CharacterSuggestion[];
      warnings: string[];
      estimatedDurationSec: number;
    }
  | { ok: false; errors: string[] };

export function validateScriptCandidate(
  raw: unknown,
  brand: BrandProfile,
  visualMix: VisualMix
): ScriptCandidateValidation {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as {
    script?: unknown;
    coverSuggestion?: unknown;
    characterSuggestions?: unknown;
  };

  const errors: string[] = [];
  const parsedScript = ScriptSchema.safeParse(obj.script);
  if (!parsedScript.success) {
    errors.push(
      ...parsedScript.error.issues.map((i) => `script.${i.path.join('.')}: ${i.message}`)
    );
  }

  const parsedCover = CoverSuggestionSchema.safeParse(obj.coverSuggestion);
  if (!parsedCover.success) {
    errors.push(
      ...parsedCover.error.issues.map((i) => `coverSuggestion.${i.path.join('.')}: ${i.message}`)
    );
  }

  if (!parsedScript.success || !parsedCover.success) {
    return { ok: false, errors };
  }

  const brandCheck = validateScriptAgainstBrand(parsedScript.data, brand);
  if (!brandCheck.valid) {
    errors.push(...brandCheck.errors);
  }

  const mixCheck = validateScriptAgainstVisualMix(parsedScript.data, visualMix);
  if (!mixCheck.valid) {
    errors.push(...mixCheck.errors);
  }

  // Ensure clip/still scenes have decoupage + English visualPrompt
  for (const scene of parsedScript.data.scenes) {
    if ((scene.kind === 'clip' || scene.kind === 'still') && !scene.decoupage?.visualPrompt?.trim()) {
      errors.push(`Scene "${scene.id}" (${scene.kind}) must include decoupage.visualPrompt`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const characterSuggestions: CharacterSuggestion[] = [];
  if (Array.isArray(obj.characterSuggestions)) {
    for (const item of obj.characterSuggestions.slice(0, 4)) {
      const parsed = CharacterSuggestionSchema.safeParse(item);
      if (parsed.success) {
        characterSuggestions.push(parsed.data);
      }
    }
  }

  return {
    ok: true,
    script: parsedScript.data,
    coverSuggestion: parsedCover.data,
    characterSuggestions,
    warnings: brandCheck.warnings,
    estimatedDurationSec: brandCheck.estimatedDurationSec,
  };
}

export function buildGenerateFromBriefPrompt(params: ScriptGenerateParams): string {
  const { brand, brief, previousEpisodes = [], existingCharacters = [], sourceImages = [] } = params;
  const sourcesTextBlock =
    brief.sourceTexts.length > 0
      ? brief.sourceTexts
          .map((s, i) => `Source [${i + 1}] (${s.title}):\n${s.content}`)
          .join('\n\n')
      : 'None';

  return [
    'You are an award-winning Iranian short-form vertical Reels director, cinematographer, motion art director, and Persian copywriter.',
    'Generate a complete high-retention 9:16 Instagram Reel script, full scene-by-scene cinematic decoupage, selective per-scene character casting, rich motion graphic specs, English Flow visual prompts (with NO text on screen), and a cover suggestion.',
    '',
    '=== BRAND CONTEXT ===',
    formatBrandContext(brand, previousEpisodes),
    '',
    '=== EXISTING BRAND / EPISODE CHARACTERS ===',
    formatExistingCharacters(existingCharacters),
    '',
    '=== EPISODE BRIEF ===',
    `Topic: ${brief.topic}`,
    `Additional Instructions: ${brief.instructions?.trim() || 'None'}`,
    `Reference Source Texts:\n${sourcesTextBlock}`,
    `Attached Reference Images Count: ${sourceImages.length}`,
    '',
    '=== VISUAL MIX REQUIREMENTS ===',
    formatVisualMixInstructions(brief.visualMix),
    '',
    CREATIVE_DIRECTION_RULES,
    '',
    '=== STRICT RULES ===',
    `- Aim for about ${Math.round(brand.contentRules.targetDurationSec * 2.4 * (brand.audio.tempo || 1))} spoken Persian words across all narration segments to meet the target duration. Distribute scene durations accordingly.`,
    '- Write natural, spoken Persian narration in script.segments; hook MUST match the start of segments[0].',
    '- Every scene MUST have complete Persian decoupage (setting, camera, action, characters).',
    '- For clip and still scenes, decoupage.visualPrompt MUST be in English, matching brand videoStylePrompt / coverStylePrompt, and explicitly free of any text, subtitles, or words.',
    '- coverSuggestion.rawImagePrompt MUST be English, no text/words/letters, and keep the top 42% clean/uncluttered for Persian typography.',
    '- coverSuggestion.headline should be a punchy 2-line curiosity-gap Persian title.',
    '',
    'Return ONLY JSON matching this structure:',
    OUTPUT_JSON_SCHEMA_DOC,
  ].join('\n');
}

export function buildManualNarrationPrompt(params: ScriptGenerateParams): string {
  const { brand, brief, previousEpisodes = [], existingCharacters = [] } = params;
  const narration = brief.manualNarration?.trim();
  if (!narration) {
    throw new Error('manualNarration is required for manual-script mode');
  }

  return [
    'You are an award-winning Iranian short-form vertical Reels director, cinematographer, and motion art director.',
    'The user provided their OWN Persian narration below. Split it cleanly into ordered script.segments WITHOUT changing, rewriting, or paraphrasing ANY of the user’s Persian narration words.',
    'Then build matching scenes, full cinematic Persian decoupage, selective per-scene character casting, rich motion graphic specs, English Flow visual prompts (no on-screen text), Instagram caption, hashtags, and a coverSuggestion.',
    '',
    '=== BRAND CONTEXT ===',
    formatBrandContext(brand, previousEpisodes),
    '',
    '=== EXISTING BRAND / EPISODE CHARACTERS ===',
    formatExistingCharacters(existingCharacters),
    '',
    '=== USER MANUAL NARRATION (KEEP WORDING VERBATIM) ===',
    narration,
    '',
    `Topic / Title Hint: ${brief.topic}`,
    `Additional Instructions: ${brief.instructions?.trim() || 'None'}`,
    '',
    '=== VISUAL MIX REQUIREMENTS ===',
    formatVisualMixInstructions(brief.visualMix),
    '',
    CREATIVE_DIRECTION_RULES,
    '',
    '=== STRICT RULES ===',
    '- Preserve the user’s exact wording across script.segments[].text.',
    '- coverSuggestion.rawImagePrompt MUST be English, no text/words, clean upper 42%.',
    '- Return ONLY JSON matching this structure:',
    OUTPUT_JSON_SCHEMA_DOC,
  ].join('\n');
}

export function buildReviseScriptPrompt(params: ScriptReviseParams): string {
  return [
    'You are an award-winning Iranian short-form vertical Reels director, cinematographer, and motion art director.',
    'Apply the user’s Persian revision instructions below to the existing script, decoupage, character casting, motion graphics, and coverSuggestion.',
    '',
    '=== BRAND CONTEXT ===',
    formatBrandContext(params.brand, params.previousEpisodes ?? []),
    '',
    '=== EXISTING BRAND / EPISODE CHARACTERS ===',
    formatExistingCharacters(params.existingCharacters),
    '',
    '=== VISUAL MIX REQUIREMENTS ===',
    formatVisualMixInstructions(params.visualMix),
    '',
    CREATIVE_DIRECTION_RULES,
    '',
    '=== CURRENT SCRIPT & COVER ===',
    JSON.stringify(
      {
        script: params.currentScript,
        coverSuggestion: params.currentCoverSuggestion ?? {
          template: params.brand.cover.template,
          headline: params.currentScript.title,
          highlightWords: [],
          rawImagePrompt: params.brand.media.coverStylePrompt,
        },
      },
      null,
      2
    ),
    '',
    '=== USER REVISION FEEDBACK ===',
    params.feedback,
    '',
    'Return ONLY updated JSON matching this structure:',
    OUTPUT_JSON_SCHEMA_DOC,
  ].join('\n');
}

export function buildRepairPrompt(params: {
  errors: string[];
  brand: BrandProfile;
  visualMix: VisualMix;
  previousRaw: unknown;
}): string {
  return [
    'Your previous JSON output failed validation. Fix ALL errors below and return ONLY valid JSON matching the exact schema.',
    'Validation errors:',
    ...params.errors.map((e) => `- ${e}`),
    '',
    formatVisualMixInstructions(params.visualMix),
    '',
    `Forbidden mentions (must NOT appear anywhere): ${params.brand.contentRules.forbiddenMentions.join(', ') || 'None'}`,
    `Max hashtags: ${params.brand.contentRules.maxHashtags}`,
    '',
    'Previous JSON:',
    JSON.stringify(params.previousRaw, null, 2),
  ].join('\n');
}

export class GeminiScriptGenerator implements ScriptGeneratorLike {
  private readonly model: string;
  private readonly apiKey?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GeminiScriptGeneratorOptions = {}) {
    this.model = options.model || process.env.GEMINI_SCRIPT_MODEL?.trim() || DEFAULT_SCRIPT_MODEL;
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async callGeminiJson(
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>,
    temperature = 0.4
  ): Promise<unknown> {
    const apiKey = this.apiKey?.trim() || resolveGeminiApiKey();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${apiKey}`;

    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature,
        },
      }),
    });

    const data = (await res.json()) as {
      error?: unknown;
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };

    if (!res.ok) {
      throw new Error(`Gemini script generation error (${res.status}): ${JSON.stringify(data.error ?? data)}`);
    }

    const rawText = data.candidates?.[0]?.content?.parts?.find((p) => typeof p.text === 'string')?.text;
    if (!rawText) {
      throw new Error('Gemini returned an empty script response');
    }

    return JSON.parse(stripJsonFences(rawText));
  }

  private async runWithRepair(params: {
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
    brand: BrandProfile;
    visualMix: VisualMix;
  }): Promise<ScriptGenResult> {
    const firstRaw = await this.callGeminiJson(params.parts, 0.45);
    const firstCheck = validateScriptCandidate(firstRaw, params.brand, params.visualMix);
    if (firstCheck.ok) {
      return {
        script: firstCheck.script,
        coverSuggestion: firstCheck.coverSuggestion,
        characterSuggestions: firstCheck.characterSuggestions,
        warnings: firstCheck.warnings,
        estimatedDurationSec: firstCheck.estimatedDurationSec,
        repaired: false,
        provider: 'gemini-api',
      };
    }

    // Automatic 1x Repair Retry
    const repairPrompt = buildRepairPrompt({
      errors: firstCheck.errors,
      brand: params.brand,
      visualMix: params.visualMix,
      previousRaw: firstRaw,
    });

    const repairedRaw = await this.callGeminiJson([{ text: repairPrompt }], 0.2);
    const repairedCheck = validateScriptCandidate(repairedRaw, params.brand, params.visualMix);
    if (repairedCheck.ok) {
      return {
        script: repairedCheck.script,
        coverSuggestion: repairedCheck.coverSuggestion,
        characterSuggestions: repairedCheck.characterSuggestions,
        warnings: repairedCheck.warnings,
        estimatedDurationSec: repairedCheck.estimatedDurationSec,
        repaired: true,
        provider: 'gemini-api',
      };
    }

    throw new Error(
      `Generated script failed validation after automatic repair retry:\n- ${repairedCheck.errors.join('\n- ')}`
    );
  }

  public async generateFromBrief(params: ScriptGenerateParams): Promise<ScriptGenResult> {
    const { brand, brief, sourceImages = [] } = params;
    const promptText = buildGenerateFromBriefPrompt(params);

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      ...sourceImages.map((img) => ({
        inlineData: { mimeType: img.mimeType, data: img.dataBase64 },
      })),
      { text: promptText },
    ];

    return this.runWithRepair({
      parts,
      brand,
      visualMix: brief.visualMix,
    });
  }

  public async decoupageFromManualNarration(params: ScriptGenerateParams): Promise<ScriptGenResult> {
    const { brand, brief, sourceImages = [] } = params;
    const promptText = buildManualNarrationPrompt(params);

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      ...sourceImages.map((img) => ({
        inlineData: { mimeType: img.mimeType, data: img.dataBase64 },
      })),
      { text: promptText },
    ];

    return this.runWithRepair({
      parts,
      brand,
      visualMix: brief.visualMix,
    });
  }

  public async reviseScript(params: ScriptReviseParams): Promise<ScriptGenResult> {
    const promptText = buildReviseScriptPrompt(params);

    return this.runWithRepair({
      parts: [{ text: promptText }],
      brand: params.brand,
      visualMix: params.visualMix,
    });
  }

  public async redesignCover(params: CoverRedesignParams): Promise<CoverRedesignResult> {
    const promptText = buildCoverRedesignPrompt(params);
    const raw = await this.callGeminiJson([{ text: promptText }], 0.6);
    const coverSuggestion = parseCoverRedesignCandidate(raw, params);
    return {
      coverSuggestion,
      provider: 'gemini-api',
    };
  }
}

export const COVER_REDESIGN_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['template', 'headline', 'highlightWords', 'rawImagePrompt'],
  properties: {
    template: {
      type: 'string',
      enum: ['paper-torn', 'dark-editorial', 'magazine-frame', 'bold-poster'],
    },
    headline: { type: 'string' },
    highlightWords: { type: 'array', items: { type: 'string' } },
    badgeText: { type: 'string' },
    episodeLabel: { type: 'string' },
    rawImagePrompt: { type: 'string' },
    characters: { type: 'array', items: { type: 'string' } },
  },
};

export function buildCoverRedesignPrompt(params: CoverRedesignParams): string {
  const {
    brand,
    episodeTitle,
    script,
    currentCover,
    existingCharacters = [],
    instructions,
    redesignText,
  } = params;

  const narrationPreview = script
    ? script.segments
        .map((s) => s.text)
        .join(' ')
        .slice(0, 700)
    : '';

  const textInstruction = redesignText
    ? [
        'TEXT REDESIGN MODE: ENABLED.',
        '- Redesign the Persian cover copy (headline, highlightWords, badgeText, episodeLabel, template) based on the user instructions and episode topic.',
        '- headline MUST be 2 punchy Persian lines separated by \\n (short line 1, slightly wider line 2).',
        '- highlightWords MUST contain 1-2 emotional/hook words that appear verbatim in headline.',
        '- badgeText MUST be a short 1-4 word Persian cognitive/topic label.',
      ].join('\n')
    : [
        'TEXT REDESIGN MODE: DISABLED (KEEP EXISTING TEXT EXACTLY AS-IS).',
        `- Keep template="${currentCover.template}", headline=${JSON.stringify(currentCover.headline)}, highlightWords=${JSON.stringify(currentCover.highlightWords ?? [])}, badgeText=${JSON.stringify(currentCover.badgeText ?? '')}, episodeLabel=${JSON.stringify(currentCover.episodeLabel ?? '')} UNCHANGED.`,
        '- Focus 100% of your creativity on crafting an extraordinary new English rawImagePrompt (and characters list) that fulfills the user instructions.',
      ].join('\n');

  return [
    'You are an award-winning Instagram Reels Cover Art Director.',
    'The user is unhappy with the current cover and wants to redesign it according to their instructions.',
    '',
    '=== BRAND COVER SYSTEM ===',
    `Brand: ${brand.identity.name} (${brand.identity.handle})`,
    `Niche: ${brand.identity.niche}`,
    `Default Template: ${brand.cover.template}`,
    `Brand Cover Style Prompt: ${brand.media.coverStylePrompt}`,
    '',
    '=== EPISODE CONTEXT ===',
    `Episode Title: ${episodeTitle}`,
    script ? `Hook: ${script.hook}` : '',
    narrationPreview ? `Narration Excerpt: ${narrationPreview}` : '',
    '',
    '=== EXISTING BRAND/EPISODE CHARACTERS ===',
    formatExistingCharacters(existingCharacters),
    '',
    '=== CURRENT COVER ===',
    JSON.stringify(
      {
        template: currentCover.template,
        headline: currentCover.headline,
        highlightWords: currentCover.highlightWords ?? [],
        badgeText: currentCover.badgeText ?? '',
        episodeLabel: currentCover.episodeLabel ?? '',
        rawImagePrompt: currentCover.rawImagePrompt ?? '',
        characters: currentCover.characters ?? [],
      },
      null,
      2
    ),
    '',
    '=== USER REDESIGN INSTRUCTIONS ===',
    instructions.trim(),
    '',
    '=== RULES ===',
    textInstruction,
    '- rawImagePrompt MUST be in vivid, art-directed English for vertical 9:16 image generation in Google Flow.',
    '- NEVER include any text, letters, numbers, typography, logos, or watermarks inside rawImagePrompt (Remotion renders all Persian text on top).',
    '- Respect the cover safe zone: keep the top 40-42% clean/uncluttered for Persian headline typography (especially for paper-torn / warm paper cream background).',
    '- Set characters to [] unless the user instructions or cover concept clearly calls for 1 specific character from EXISTING CHARACTERS (use their exact flowAssetTitle slug).',
    '- Return ONLY a valid JSON object matching:',
    '{"template":"paper-torn|dark-editorial|magazine-frame|bold-poster","headline":"...","highlightWords":["..."],"badgeText":"...","episodeLabel":"...","rawImagePrompt":"...","characters":[]}',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseCoverRedesignCandidate(
  raw: unknown,
  params: CoverRedesignParams
): CoverSuggestion {
  const obj =
    raw && typeof raw === 'object' && 'coverSuggestion' in (raw as Record<string, unknown>)
      ? (raw as { coverSuggestion: unknown }).coverSuggestion
      : raw;

  const parsed = CoverSuggestionSchema.parse(obj);
  if (!params.redesignText) {
    return {
      template: params.currentCover.template,
      headline: params.currentCover.headline,
      highlightWords: params.currentCover.highlightWords ?? [],
      badgeText: params.currentCover.badgeText,
      episodeLabel: params.currentCover.episodeLabel,
      rawImagePrompt: parsed.rawImagePrompt,
      characters: parsed.characters,
    };
  }
  return parsed;
}
