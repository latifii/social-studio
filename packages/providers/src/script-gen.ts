import {
  BrandProfile,
  CoverSuggestion,
  CoverSuggestionSchema,
  EpisodeBrief,
  Script,
  ScriptSchema,
  VisualMix,
  validateScriptAgainstBrand,
  validateScriptAgainstVisualMix,
} from '@studio/schema';
import { resolveGeminiApiKey } from './tts.js';

export const DEFAULT_SCRIPT_MODEL = 'gemini-3.8-flash';

export interface ScriptGenSourceImage {
  mimeType: string;
  dataBase64: string;
  label?: string;
}

export interface PreviousEpisodeSummary {
  title: string;
  hook?: string | null;
}

export interface ScriptGenResult {
  script: Script;
  coverSuggestion: CoverSuggestion;
  warnings: string[];
  estimatedDurationSec: number;
  repaired: boolean;
}

export interface GeminiScriptGeneratorOptions {
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function formatBrandContext(brand: BrandProfile, previousEpisodes: PreviousEpisodeSummary[]): string {
  const prevLines =
    previousEpisodes.length > 0
      ? previousEpisodes
          .slice(-15)
          .map((ep, idx) => `${idx + 1}. ${ep.title}${ep.hook ? ` — هوک: ${ep.hook}` : ''}`)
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
        "motion": "kenburns-in | kenburns-out | pan | none (فقط برای still)",
        "decoupage": {
          "setting": "لوکیشن و فضای صحنه به فارسی",
          "camera": "زاویه و حرکت دوربین به فارسی",
          "action": "رخداد بصری دقیق به فارسی",
          "overlayNote": "توضیح اختیاری گرافیک/متن روی صحنه",
          "visualPrompt": "English prompt for Flow AI video/image generation with NO text, NO captions, NO words on screen (required for clip/still)",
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
    "rawImagePrompt": "English prompt for 9:16 raw cover image, clean uncluttered upper 42% space for typography, NO text, NO letters, NO words"
  }
}`;

export class GeminiScriptGenerator {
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

  private validateCandidate(
    raw: unknown,
    brand: BrandProfile,
    visualMix: VisualMix
  ):
    | {
        ok: true;
        script: Script;
        coverSuggestion: CoverSuggestion;
        warnings: string[];
        estimatedDurationSec: number;
      }
    | { ok: false; errors: string[] } {
    const obj = (raw && typeof raw === 'object' ? raw : {}) as {
      script?: unknown;
      coverSuggestion?: unknown;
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

    return {
      ok: true,
      script: parsedScript.data,
      coverSuggestion: parsedCover.data,
      warnings: brandCheck.warnings,
      estimatedDurationSec: brandCheck.estimatedDurationSec,
    };
  }

  private async runWithRepair(params: {
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
    brand: BrandProfile;
    visualMix: VisualMix;
  }): Promise<ScriptGenResult> {
    const firstRaw = await this.callGeminiJson(params.parts, 0.45);
    const firstCheck = this.validateCandidate(firstRaw, params.brand, params.visualMix);
    if (firstCheck.ok) {
      return {
        script: firstCheck.script,
        coverSuggestion: firstCheck.coverSuggestion,
        warnings: firstCheck.warnings,
        estimatedDurationSec: firstCheck.estimatedDurationSec,
        repaired: false,
      };
    }

    // Automatic 1x Repair Retry
    const repairPrompt = [
      'Your previous JSON output failed validation. Fix ALL errors below and return ONLY valid JSON matching the exact schema.',
      'Validation errors:',
      ...firstCheck.errors.map((e) => `- ${e}`),
      '',
      formatVisualMixInstructions(params.visualMix),
      '',
      `Forbidden mentions (must NOT appear anywhere): ${params.brand.contentRules.forbiddenMentions.join(', ') || 'None'}`,
      `Max hashtags: ${params.brand.contentRules.maxHashtags}`,
      '',
      'Previous JSON:',
      JSON.stringify(firstRaw, null, 2),
    ].join('\n');

    const repairedRaw = await this.callGeminiJson([{ text: repairPrompt }], 0.2);
    const repairedCheck = this.validateCandidate(repairedRaw, params.brand, params.visualMix);
    if (repairedCheck.ok) {
      return {
        script: repairedCheck.script,
        coverSuggestion: repairedCheck.coverSuggestion,
        warnings: repairedCheck.warnings,
        estimatedDurationSec: repairedCheck.estimatedDurationSec,
        repaired: true,
      };
    }

    throw new Error(
      `Generated script failed validation after automatic repair retry:\n- ${repairedCheck.errors.join('\n- ')}`
    );
  }

  public async generateFromBrief(params: {
    brand: BrandProfile;
    brief: EpisodeBrief;
    previousEpisodes?: PreviousEpisodeSummary[];
    sourceImages?: ScriptGenSourceImage[];
  }): Promise<ScriptGenResult> {
    const { brand, brief, previousEpisodes = [], sourceImages = [] } = params;
    const sourcesTextBlock =
      brief.sourceTexts.length > 0
        ? brief.sourceTexts
            .map((s, i) => `Source [${i + 1}] (${s.title}):\n${s.content}`)
            .join('\n\n')
        : 'None';

    const promptText = [
      'You are an expert Iranian short-form vertical Reels director and Persian copywriter.',
      'Generate a complete high-retention 9:16 Instagram Reel script, full scene-by-scene decoupage, English Flow visual prompts (with NO text on screen), and a cover suggestion.',
      '',
      '=== BRAND CONTEXT ===',
      formatBrandContext(brand, previousEpisodes),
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
      '=== STRICT RULES ===',
      '- Write natural, spoken Persian narration in script.segments; hook MUST match the start of segments[0].',
      '- Every scene MUST have complete Persian decoupage (setting, camera, action).',
      '- For clip and still scenes, decoupage.visualPrompt MUST be in English, matching brand videoStylePrompt / coverStylePrompt, and explicitly free of any text, subtitles, or words.',
      '- coverSuggestion.rawImagePrompt MUST be English, no text/words/letters, and keep the top 42% clean/uncluttered for Persian typography.',
      '- coverSuggestion.headline should be a punchy 2-line curiosity-gap Persian title.',
      '',
      'Return ONLY JSON matching this structure:',
      OUTPUT_JSON_SCHEMA_DOC,
    ].join('\n');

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

  public async decoupageFromManualNarration(params: {
    brand: BrandProfile;
    brief: EpisodeBrief;
    previousEpisodes?: PreviousEpisodeSummary[];
    sourceImages?: ScriptGenSourceImage[];
  }): Promise<ScriptGenResult> {
    const { brand, brief, previousEpisodes = [], sourceImages = [] } = params;
    const narration = brief.manualNarration?.trim();
    if (!narration) {
      throw new Error('manualNarration is required for manual-script mode');
    }

    const promptText = [
      'You are an expert Iranian short-form vertical Reels director.',
      'The user provided their OWN Persian narration below. Split it cleanly into ordered script.segments WITHOUT changing, rewriting, or paraphrasing ANY of the user’s Persian narration words.',
      'Then build matching scenes, full Persian decoupage, English Flow visual prompts (no on-screen text), Instagram caption, hashtags, and a coverSuggestion.',
      '',
      '=== BRAND CONTEXT ===',
      formatBrandContext(brand, previousEpisodes),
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
      '=== STRICT RULES ===',
      '- Preserve the user’s exact wording across script.segments[].text.',
      '- coverSuggestion.rawImagePrompt MUST be English, no text/words, clean upper 42%.',
      '- Return ONLY JSON matching this structure:',
      OUTPUT_JSON_SCHEMA_DOC,
    ].join('\n');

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

  public async reviseScript(params: {
    brand: BrandProfile;
    currentScript: Script;
    currentCoverSuggestion?: CoverSuggestion | null;
    visualMix: VisualMix;
    feedback: string;
  }): Promise<ScriptGenResult> {
    const promptText = [
      'You are an expert Iranian short-form vertical Reels director.',
      'Apply the user’s Persian revision instructions below to the existing script, decoupage, and coverSuggestion.',
      '',
      '=== BRAND CONTEXT ===',
      formatBrandContext(params.brand, []),
      '',
      '=== VISUAL MIX REQUIREMENTS ===',
      formatVisualMixInstructions(params.visualMix),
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

    return this.runWithRepair({
      parts: [{ text: promptText }],
      brand: params.brand,
      visualMix: params.visualMix,
    });
  }
}
