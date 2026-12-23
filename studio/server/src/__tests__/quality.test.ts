import { describe, expect, it } from 'vitest';
import { captionGroups, type CaptionWord } from '@studio/schema';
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
});
