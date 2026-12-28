import { describe, expect, it } from 'vitest';
import { buildVideoProps, captionGroups, EpisodeCaptionsSchema, resolveBrandProfile, ScriptSchema, type CaptionWord } from '@studio/schema';
import { readFileSync } from 'node:fs';
import { checkSync, subtitleChecks, textBounds } from '../services/output-checks.js';

describe('Output quality', () => {
  it('distinguishes start offsets, audio truncation, narration drift and missing audio', () => {
    const video = { start_time: '0', duration: '5' };
    expect(checkSync(video, { duration: '5.03' }).status).toBe('pass');
    expect(checkSync(video, { start_time: '0.120', duration: '5' }).status).toBe('warn');
    expect(checkSync(video, { start_time: '0.4', duration: '4.6' }).status).toBe('fail');
    expect(checkSync(video, { duration: '4.2' }).status).toBe('fail');
    expect(checkSync(video, video, 4400).status).toBe('pass');
    expect(checkSync(video, { duration: '4.4' }, 4400).status).toBe('pass');
    expect(checkSync(video, video, 4100).status).toBe('fail');
    expect(checkSync(video).status).toBe('fail');
  });

  it('keeps Persian words intact, splits pauses and flags timing errors and fast captions', () => {
    const first: CaptionWord = { text: 'می‌توانیم', segmentId: 's1', startMs: 0, endMs: 600 };
    const next = { ...first, startMs: 1300, endMs: 1900 };
    expect(captionGroups([first, next])).toEqual([[first], [next]]);
    expect(subtitleChecks([first, next], 2000).map(c => c.status)).toEqual(['pass','pass']);
    expect(subtitleChecks([first, { ...next, startMs: 400 }])[0].status).toBe('fail');
    expect(subtitleChecks([first, next], 1600)[0].status).toBe('fail');
    expect(subtitleChecks([{ ...first, endMs: 50 }])[1].status).toBe('warn');
    expect(subtitleChecks([{ ...first, endMs: 0 }])[0].status).toBe('fail');
  });

  it('reports the first visible layout problem even on the first frame', () => {
    expect(textBounds(undefined, false).status).toBe('warn');
    expect(textBounds({ frames: 1 }, true).status).toBe('pass');
    const check = textBounds({ frames: 2, captionOutsideMs: 0, collisionMs: 350 }, false);
    expect(check.status).toBe('warn');
    expect(check.details).toContain('0.00');
    expect(check.details).toContain('0.35');
  });

  it('respects phrase breaks, episode styling and a single scene override without changing brand defaults', () => {
    const { resolved: brand } = resolveBrandProfile({
      slug: 'bugezehn', extends: 'preset:fa-edu-explainer',
      identity: { name: 'باگ ذهن', handle: '@bugezehn', language: 'fa', niche: 'روانشناسی' },
    }, name => JSON.parse(readFileSync(new URL('../../../../presets/' + name + '.json', import.meta.url), 'utf8')));
    const input = {
      brand,
      script: ScriptSchema.parse({
        title: 'اثر هاله‌ای', hook: 'چرا؟', cta: 'بفرست', caption: 'تست', hashtags: ['#تست'],
        segments: [{ id: 'a', text: 'چرا این‌طور؟' }, { id: 'b', text: 'تصور کن' }],
        scenes: [
          { id: 'first', kind: 'clip', segmentIds: ['a'], shotKey: 'one' },
          { id: 'face', kind: 'still', segmentIds: ['b'], shotKey: 'two' },
        ],
      }),
      captions: [
        { segmentId: 'a', text: 'چرا', startMs: 730, endMs: 1000, pageBreakAfter: true },
        { segmentId: 'a', text: 'این‌طور؟', startMs: 1000, endMs: 1800 },
        { segmentId: 'b', text: 'تصور', startMs: 2000, endMs: 2400 },
        { segmentId: 'b', text: 'کن', startMs: 2400, endMs: 2600 },
      ],
      narrationDurationMs: 2700, audio: { narrationKey: 'voice.m4a', duckDb: -6 },
      assetMap: { one: 'a.mp4', two: 'b.png' }, assetDurations: { one: 1600 },
    };
    const defaults = buildVideoProps(input);
    const scanned = {
      ...input,
      faceScans: {
        one: { status: 'done' as const, bands: [{ top: 220, bottom: 730 }] },
        two: { status: 'done' as const, bands: [{ top: 775, bottom: 1397 }] },
      },
    };
    expect(buildVideoProps(scanned).scenes.map(s => s.captionPosition)).toEqual(['lower-third', 'upper-third']);
    const manual = buildVideoProps({ ...scanned, captionSettings: { scenePositions: { face: 'lower-third' } } });
    expect(manual.scenes[1].captionPosition).toBe('lower-third');
    const lowered = buildVideoProps({ ...scanned, captionSettings: { lowerOffset: 480 } });
    expect(lowered.scenes[1].captionPosition).toBe('lower-third');
    const captionSettings = EpisodeCaptionsSchema.parse({ style: 'pill', scenePositions: { face: 'upper-third' } });
    const props = buildVideoProps({ ...input, captionSettings });
    expect(captionGroups(props.captions).map(group => group.length)).toEqual([1, 1, 2]);
    expect(props.brand.captions.style).toBe('pill');
    expect(props.scenes.map(s => s.captionPosition)).toEqual([undefined, 'upper-third']);
    expect(props.scenes[0]).toMatchObject({ startMs: 0, endMs: 2000, playbackRate: 0.8 });
    expect(props.scenes[1].playbackRate).toBeUndefined();
    for (const style of ['outline', 'marker', 'yellow', 'paper', 'cinema', 'minimal', 'word-highlight', 'pill']) {
      const settings = { style, position: 'lower-third', lowerOffset: 240, motion: 'none', fontSize: 54 };
      const changed = buildVideoProps({ ...input, captionSettings: EpisodeCaptionsSchema.parse(settings) });
      expect(changed.brand.captions).toMatchObject(settings);
      expect(changed.captions).toEqual(defaults.captions);
    }
    for (const bad of [{ fontSize: 80 }, { motion: 'jump' }, { lowerOffset: 800 }]) {
      expect(EpisodeCaptionsSchema.safeParse(bad).success).toBe(false);
    }
    expect(buildVideoProps(input)).toEqual(defaults);
    expect(EpisodeCaptionsSchema.safeParse({ style: 'unknown' }).success).toBe(false);
    expect(EpisodeCaptionsSchema.safeParse({ scenePositions: { face: 'offscreen' } }).success).toBe(false);
  });
});
