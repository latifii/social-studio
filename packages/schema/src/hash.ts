import crypto from 'node:crypto';

/**
 * Recursively sorts object keys so JSON serialization is deterministic across runs.
 */
export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      const v = obj[key];
      if (v !== undefined) {
        sorted[key] = sortKeysDeep(v);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hashCanonical(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

export function computeAudioInputHash(input: {
  normalizedText: string;
  pronunciation: Record<string, string>;
  ttsModel: string;
  voice: string;
  tempo: number;
  stylePrompt: string;
  normalizerVersion: string;
}): string {
  return hashCanonical(input);
}

export function computeTimestampsInputHash(input: {
  audioSha256: string;
  narrationText: string;
  transcribeModel: string;
  alignmentVersion: string;
}): string {
  return hashCanonical(input);
}

export function computeAssetInputHash(input: {
  shot: unknown;
  stylePrompt: string;
  referenceSha256s: string[];
  provider: string;
}): string {
  return hashCanonical(input);
}

export function computeCoverInputHash(input: {
  coverProps: unknown;
  brandCover: unknown;
  rawImageSha256: string;
  templateHash: string;
  fontsHash: string;
}): string {
  return hashCanonical(input);
}

export function computeVideoInputHash(input: {
  videoProps: unknown;
  audioSha256: string;
  timestampsSha256: string;
  assetSha256s: Record<string, string>;
  bundleHash: string;
}): string {
  return hashCanonical(input);
}

export function computePackageInputHash(input: {
  videoSha256: string;
  coverSha256: string;
  captionSha256: string;
}): string {
  return hashCanonical(input);
}
