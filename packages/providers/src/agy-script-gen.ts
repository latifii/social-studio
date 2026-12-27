import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BrandProfile, VisualMix } from '@studio/schema';
import type { AgyRunResult, AgySessionManager, AgyTokenUsage } from './agy-cli.js';
import {
  COVER_REDESIGN_JSON_SCHEMA,
  CoverRedesignParams,
  CoverRedesignResult,
  SCRIPT_GEN_JSON_SCHEMA,
  ScriptGenResult,
  ScriptGenSourceImage,
  ScriptGenerateParams,
  ScriptGeneratorLike,
  ScriptReviseParams,
  buildCoverRedesignPrompt,
  buildGenerateFromBriefPrompt,
  buildManualNarrationPrompt,
  buildRepairPrompt,
  buildReviseScriptPrompt,
  extractJsonObject,
  parseCoverRedesignCandidate,
  validateScriptCandidate,
} from './script-gen.js';

const AGY_AGENT_PREAMBLE =
  'Do NOT run shell commands or modify any files. Only read explicitly listed reference image files if provided. Return ONLY valid JSON matching the required schema.';

function parseAgyJson(res: AgyRunResult): unknown {
  if (res.structuredOutput && typeof res.structuredOutput === 'object') {
    return res.structuredOutput;
  }
  const raw = extractJsonObject(res.text);
  if (!raw.trim()) {
    throw new Error('Antigravity CLI returned an empty response');
  }
  return JSON.parse(raw);
}

function mergeUsage(a?: AgyTokenUsage, b?: AgyTokenUsage): AgyTokenUsage | undefined {
  if (!a && !b) return undefined;
  return {
    inputTokens: (a?.inputTokens ?? 0) + (b?.inputTokens ?? 0),
    outputTokens: (a?.outputTokens ?? 0) + (b?.outputTokens ?? 0),
    thinkingTokens: (a?.thinkingTokens ?? 0) + (b?.thinkingTokens ?? 0),
    cacheReadTokens: (a?.cacheReadTokens ?? 0) + (b?.cacheReadTokens ?? 0),
    totalTokens: (a?.totalTokens ?? 0) + (b?.totalTokens ?? 0),
  };
}

function extFromMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('png')) return '.png';
  if (lower.includes('webp')) return '.webp';
  return '.jpg';
}

export class AgyScriptGenerator implements ScriptGeneratorLike {
  constructor(private readonly sessionManager: AgySessionManager) {}

  private async prepareImageRefs(sourceImages: ScriptGenSourceImage[]): Promise<{
    imageNoteLines: string[];
    addDirs: string[];
    cleanup: () => void;
  }> {
    if (sourceImages.length === 0) {
      return { imageNoteLines: [], addDirs: [], cleanup: () => undefined };
    }

    let tmpDir: string | null = null;
    const addDirs = new Set<string>();
    const paths: string[] = [];

    for (let i = 0; i < sourceImages.length; i++) {
      const img = sourceImages[i];
      if (img.filePath && fs.existsSync(img.filePath)) {
        const resolved = path.resolve(img.filePath);
        paths.push(resolved);
        addDirs.add(path.dirname(resolved));
      } else if (img.dataBase64) {
        if (!tmpDir) {
          tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-agy-imgs-'));
          addDirs.add(tmpDir);
        }
        const safeLabel = (img.label || `ref-${i + 1}`).replace(/[^a-zA-Z0-9._-]/g, '-');
        const ext = path.extname(safeLabel) || extFromMime(img.mimeType);
        const fileName = safeLabel.endsWith(ext) ? safeLabel : `${safeLabel}${ext}`;
        const outPath = path.join(tmpDir, `${i + 1}-${fileName}`);
        fs.writeFileSync(outPath, Buffer.from(img.dataBase64, 'base64'));
        paths.push(outPath);
      }
    }

    const imageNoteLines =
      paths.length > 0
        ? [
            '=== REFERENCE IMAGES (inspect with read_file if helpful) ===',
            ...paths.map((p, idx) => `- Image ${idx + 1}: ${p}`),
            '',
          ]
        : [];

    return {
      imageNoteLines,
      addDirs: [...addDirs],
      cleanup: () => {
        if (tmpDir) {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      },
    };
  }

  private async runWithRepair(params: {
    episodeId?: string;
    prompt: string;
    addDirs?: string[];
    brand: BrandProfile;
    visualMix: VisualMix;
  }): Promise<ScriptGenResult> {
    const firstRes = await this.sessionManager.runScoped(params.episodeId, {
      prompt: `${AGY_AGENT_PREAMBLE}\n\n${params.prompt}`,
      jsonSchema: SCRIPT_GEN_JSON_SCHEMA,
      addDirs: params.addDirs,
    });

    const firstRaw = parseAgyJson(firstRes);
    const firstCheck = validateScriptCandidate(firstRaw, params.brand, params.visualMix);
    if (firstCheck.ok) {
      return {
        script: firstCheck.script,
        coverSuggestion: firstCheck.coverSuggestion,
        characterSuggestions: firstCheck.characterSuggestions,
        warnings: firstCheck.warnings,
        estimatedDurationSec: firstCheck.estimatedDurationSec,
        repaired: false,
        provider: 'agy-cli',
        conversationId: firstRes.conversationId,
        usage: firstRes.usage,
      };
    }

    // Automatic 1x Repair Retry in an isolated session so repair never bloats episode session history
    const repairPrompt = buildRepairPrompt({
      errors: firstCheck.errors,
      brand: params.brand,
      visualMix: params.visualMix,
      previousRaw: firstRaw,
    });

    const repairRes = await this.sessionManager.runIsolated({
      prompt: `${AGY_AGENT_PREAMBLE}\n\n${repairPrompt}`,
      jsonSchema: SCRIPT_GEN_JSON_SCHEMA,
    });

    const repairedRaw = parseAgyJson(repairRes);
    const repairedCheck = validateScriptCandidate(repairedRaw, params.brand, params.visualMix);
    if (repairedCheck.ok) {
      return {
        script: repairedCheck.script,
        coverSuggestion: repairedCheck.coverSuggestion,
        characterSuggestions: repairedCheck.characterSuggestions,
        warnings: repairedCheck.warnings,
        estimatedDurationSec: repairedCheck.estimatedDurationSec,
        repaired: true,
        provider: 'agy-cli',
        conversationId: firstRes.conversationId,
        usage: mergeUsage(firstRes.usage, repairRes.usage),
      };
    }

    throw new Error(
      `Generated script (agy) failed validation after automatic repair retry:\n- ${repairedCheck.errors.join('\n- ')}`
    );
  }

  public async generateFromBrief(params: ScriptGenerateParams): Promise<ScriptGenResult> {
    const refs = await this.prepareImageRefs(params.sourceImages ?? []);
    try {
      const basePrompt = buildGenerateFromBriefPrompt(params);
      const fullPrompt =
        refs.imageNoteLines.length > 0
          ? `${refs.imageNoteLines.join('\n')}\n${basePrompt}`
          : basePrompt;

      return await this.runWithRepair({
        episodeId: params.episodeId,
        prompt: fullPrompt,
        addDirs: refs.addDirs,
        brand: params.brand,
        visualMix: params.brief.visualMix,
      });
    } finally {
      refs.cleanup();
    }
  }

  public async decoupageFromManualNarration(
    params: ScriptGenerateParams
  ): Promise<ScriptGenResult> {
    const refs = await this.prepareImageRefs(params.sourceImages ?? []);
    try {
      const basePrompt = buildManualNarrationPrompt(params);
      const fullPrompt =
        refs.imageNoteLines.length > 0
          ? `${refs.imageNoteLines.join('\n')}\n${basePrompt}`
          : basePrompt;

      return await this.runWithRepair({
        episodeId: params.episodeId,
        prompt: fullPrompt,
        addDirs: refs.addDirs,
        brand: params.brand,
        visualMix: params.brief.visualMix,
      });
    } finally {
      refs.cleanup();
    }
  }

  public async reviseScript(params: ScriptReviseParams): Promise<ScriptGenResult> {
    const prompt = buildReviseScriptPrompt(params);
    return this.runWithRepair({
      episodeId: params.episodeId,
      prompt,
      brand: params.brand,
      visualMix: params.visualMix,
    });
  }

  public async redesignCover(params: CoverRedesignParams): Promise<CoverRedesignResult> {
    const prompt = buildCoverRedesignPrompt(params);
    const res = await this.sessionManager.runScoped(params.episodeId, {
      prompt: `${AGY_AGENT_PREAMBLE}\n\n${prompt}`,
      jsonSchema: COVER_REDESIGN_JSON_SCHEMA,
    });
    const raw = parseAgyJson(res);
    const coverSuggestion = parseCoverRedesignCandidate(raw, params);
    return {
      coverSuggestion,
      provider: 'agy-cli',
      conversationId: res.conversationId,
      usage: res.usage,
    };
  }
}
