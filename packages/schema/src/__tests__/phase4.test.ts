import { describe, expect, it } from 'vitest';
import {
  CoverPropsSchema,
  CoverSuggestionSchema,
  EpisodeAudioConfigSchema,
  EpisodeBriefSchema,
  FlowMcpConfigSchema,
  PipelineStateSchema,
  ScriptSchema,
  VisualMixSchema,
  validateScriptAgainstVisualMix,
} from '../index.js';

describe('Phase 4 Schemas (@studio/schema)', () => {
  it('validates VisualMix, EpisodeBrief, EpisodeAudioConfig, PipelineState, FlowMcpConfig', () => {
    expect(() =>
      VisualMixSchema.parse({ preset: 'custom', videoCount: 0, imageCount: 0, motionCount: 0 })
    ).toThrow();

    const mix = VisualMixSchema.parse({
      preset: 'video-image-motion',
      videoCount: 1,
      imageCount: 1,
      motionCount: 1,
    });

    const brief = EpisodeBriefSchema.parse({
      mode: 'ai-brief',
      topic: 'اثر لنگر در قیمت‌گذاری',
      sourceTexts: [{ title: 'خلاصه', content: 'متن منبع آزمایشی' }],
      sourceImageKeys: ['brands/bugezehn/episodes/ep02/brief-sources/ref.png'],
      visualMix: mix,
    });
    expect(brief.visualMix.videoCount).toBe(1);

    expect(() =>
      EpisodeBriefSchema.parse({
        topic: 'تست',
        sourceImageKeys: ['1', '2', '3', '4', '5', '6', '7'],
        visualMix: mix,
      })
    ).toThrow();

    const audioCfg = EpisodeAudioConfigSchema.parse({
      source: 'tts',
      voice: 'Kore',
      tempo: 1.15,
      tonePreset: 'energetic',
      stylePrompt: 'پرانرژی',
    });
    expect(audioCfg.tempo).toBe(1.15);

    const pipeline = PipelineStateSchema.parse({ active: true, stage: 'media_gen' });
    expect(pipeline.stage).toBe('media_gen');

    const mcpCfg = FlowMcpConfigSchema.parse({ command: 'node', args: ['dist/index.js'] });
    expect(mcpCfg.args).toEqual(['dist/index.js']);

    const coverSug = CoverSuggestionSchema.parse({
      template: 'paper-torn',
      headline: 'چرا گران‌تر را\nانتخاب می‌کنی؟',
      highlightWords: ['گران‌تر'],
      rawImagePrompt: 'Clay figure looking at two cups, clean top 42%, no text',
    });
    expect(coverSug.highlightWords).toEqual(['گران‌تر']);

    const draftCover = CoverPropsSchema.parse({
      template: 'paper-torn',
      headline: 'تیتر آزمایشی',
      rawImagePrompt: 'Clay scene',
    });
    expect(draftCover.rawImageKey).toBe('');
  });

  it('validates ScriptScene decoupage and validateScriptAgainstVisualMix', () => {
    const script = ScriptSchema.parse({
      title: 'تست دکوپاژ',
      hook: 'چرا؟',
      segments: [
        { id: 's01', text: 'بخش اول' },
        { id: 's02', text: 'بخش دوم' },
        { id: 's03', text: 'بخش سوم' },
      ],
      scenes: [
        {
          id: 'sc01',
          segmentIds: ['s01'],
          kind: 'clip',
          shotKey: 'shot-01',
          decoupage: {
            setting: 'کافه دنج',
            camera: 'نمای بسته',
            action: 'شخصیت به منو نگاه می‌کند',
            visualPrompt: 'Clay character looking at cafe menu, no text',
            targetDurationSec: 4,
          },
        },
        {
          id: 'sc02',
          segmentIds: ['s02'],
          kind: 'still',
          shotKey: 'shot-02',
          motion: 'kenburns-in',
          decoupage: {
            setting: 'میز چوبی',
            camera: 'زاویه بالا',
            action: 'سه لیوان در اندازه‌های مختلف',
            visualPrompt: 'Three clay cups on wooden table, no text',
          },
        },
        {
          id: 'sc03',
          segmentIds: ['s03'],
          kind: 'kinetic-text',
          onScreenText: 'اثر تله',
        },
      ],
      cta: 'ارسال کن',
      caption: 'کپشن',
      hashtags: ['#روانشناسی'],
    });

    const ok = validateScriptAgainstVisualMix(script, {
      preset: 'video-image-motion',
      videoCount: 1,
      imageCount: 1,
      motionCount: 1,
    });
    expect(ok.valid).toBe(true);

    const mismatch = validateScriptAgainstVisualMix(script, {
      preset: 'video-only',
      videoCount: 3,
      imageCount: 0,
      motionCount: 0,
    });
    expect(mismatch.valid).toBe(false);
    expect(mismatch.errors.length).toBe(3);
  });
});
