import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildVideoProps,
  canonicalJson,
  hashCanonical,
  resolveBrandProfile,
  resolveEffectiveMaxCredits,
  ScriptSchema,
  ShotSchema,
  validateScriptAgainstBrand,
} from '../index.js';

const presetsDir = path.resolve(import.meta.dirname, '../../../../presets');
const loadPreset = (name: string) =>
  JSON.parse(fs.readFileSync(path.join(presetsDir, `${name}.json`), 'utf8'));

describe('@studio/schema', () => {
  it('computes identical canonical hashes regardless of key order', () => {
    const a = { b: 2, a: { y: true, x: [3, 1] } };
    const b = { a: { x: [3, 1], y: true }, b: 2 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(hashCanonical(a)).toBe(hashCanonical(b));
  });

  it('resolves brand profile extending preset:fa-edu-explainer', () => {
    const { resolved, presetHash } = resolveBrandProfile(
      {
        slug: 'bugezehn',
        extends: 'preset:fa-edu-explainer',
        identity: {
          name: 'باگ ذهن',
          handle: '@bugezehn',
          language: 'fa',
          niche: 'خطاهای شناختی',
        },
        cover: { brandFooter: 'باگ ذهن' },
      },
      loadPreset
    );
    expect(presetHash).toMatch(/^[a-f0-9]{64}$/);
    expect(resolved.cover.template).toBe('paper-torn');
    expect(resolved.media.maxCreditsPerScene).toBeNull();
  });

  it('resolves effective max_credits properly (optional user cap vs unlimited default)', () => {
    const { resolved } = resolveBrandProfile(
      {
        slug: 'test-brand',
        extends: 'preset:fa-dark-editorial',
        identity: {
          name: 'تست',
          handle: '@test',
          language: 'fa',
          niche: 'فناوری',
        },
      },
      loadPreset
    );

    const shotNoCap = ShotSchema.parse({
      shotKey: 'shot-01',
      type: 'video',
      prompt: 'A glowing circuit board',
      durationSec: 5,
    });
    expect(resolveEffectiveMaxCredits(shotNoCap, resolved)).toBe(1_000_000);

    const shotWithCap = ShotSchema.parse({
      shotKey: 'shot-02',
      type: 'video',
      prompt: 'Macro chip',
      durationSec: 5,
      maxCredits: 40,
    });
    expect(resolveEffectiveMaxCredits(shotWithCap, resolved)).toBe(40);
  });

  it('validates script segment contiguity, forbiddenMentions, and builds VideoProps', () => {
    const { resolved: brand } = resolveBrandProfile(
      {
        slug: 'bugezehn',
        extends: 'preset:fa-edu-explainer',
        identity: { name: 'باگ ذهن', handle: '@bugezehn', language: 'fa', niche: 'روانشناسی' },
      },
      loadPreset
    );

    const badScript = ScriptSchema.parse({
      title: 'تست',
      hook: 'چرا؟',
      segments: [
        { id: 's01', text: 'این نکته از نام کتاب گرفته شده است.' },
        { id: 's02', text: 'دومین جمله.' },
      ],
      scenes: [
        { id: 'sc01', segmentIds: ['s02'], kind: 'kinetic-text', onScreenText: '۲' },
        { id: 'sc02', segmentIds: ['s01'], kind: 'kinetic-text', onScreenText: '۱' },
      ],
      cta: 'بفرست',
      caption: 'کپشن',
      hashtags: ['#تست'],
    });
    const badRes = validateScriptAgainstBrand(badScript, brand);
    expect(badRes.valid).toBe(false);
    expect(badRes.errors.some((e) => e.includes('contiguous order'))).toBe(true);
    expect(badRes.errors.some((e) => e.includes('Forbidden mention'))).toBe(true);

    const goodScript = ScriptSchema.parse({
      title: 'تست خوب',
      hook: 'چرا مغز فریب می‌خورد؟',
      segments: [
        { id: 's01', text: 'چرا مغز فریب می‌خورد؟' },
        { id: 's02', text: 'به خاطر خطای مقایسه.' },
      ],
      scenes: [
        { id: 'sc01', segmentIds: ['s01'], kind: 'still', shotKey: 'shot-01', motion: 'kenburns-in' },
        { id: 'sc02', segmentIds: ['s02'], kind: 'kinetic-text', onScreenText: 'خطای مقایسه' },
      ],
      cta: 'ذخیره کن',
      caption: 'توضیح کوتاه',
      hashtags: ['#روانشناسی'],
    });
    const goodRes = validateScriptAgainstBrand(goodScript, brand);
    expect(goodRes.valid).toBe(true);

    const videoProps = buildVideoProps({
      script: goodScript,
      brand,
      captions: [
        { text: 'چرا', startMs: 0, endMs: 400, segmentId: 's01' },
        { text: 'مغز', startMs: 400, endMs: 900, segmentId: 's01' },
        { text: 'به', startMs: 1200, endMs: 1500, segmentId: 's02' },
      ],
      assetMap: { 'shot-01': 'brands/bugezehn/episodes/02/assets/shot-01/img.png' },
      audio: { narrationKey: 'brands/bugezehn/episodes/02/audio/narration.m4a', duckDb: -6 },
      narrationDurationMs: 3000,
    });

    expect(videoProps.durationMs).toBe(3600);
    expect(videoProps.scenes[0].startMs).toBe(0);
    expect(videoProps.scenes[0].endMs).toBe(1200);
    expect(videoProps.scenes[1].startMs).toBe(1200);
    expect(videoProps.scenes[1].endMs).toBe(3600);
  });
});
