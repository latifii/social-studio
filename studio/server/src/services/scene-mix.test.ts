import { describe, expect, it } from 'vitest';
import { EpisodeBriefSchema, type Script, type VisualMix } from '@studio/schema';
import { applyScenePlan, planNarration } from './scene-mix.js';

const original: Script = {
  title: 'عنوان', hook: 'شروع', cta: 'پایان', caption: 'کپشن', hashtags: ['#تست'],
  segments: [{ id: 's1', text: 'شروع یک داستان تازه' }, { id: 's2', text: 'پایان آن' }],
  scenes: [
    { id: 'a', segmentIds: ['s1'], kind: 'clip', shotKey: 'one' },
    { id: 'b', segmentIds: ['s2'], kind: 'still', shotKey: 'two' },
  ],
};
const mix: VisualMix = { preset: 'custom', videoCount: 1, imageCount: 1, motionCount: 1 };

describe('episode controls', () => {
  it('uses only proposed visuals even when AI rewrites the script', () => {
    const result = applyScenePlan(original, mix, planNarration(original, mix), {
      ...original, title: 'changed', caption: 'changed', segments: [{ id: 'oops', text: 'changed' }],
      scenes: [...original.scenes, { id: 'c', kind: 'title-card', onScreenText: 'پایان', segmentIds: ['oops'] }],
    });
    expect(result.segments.map(s => s.text).join(' ')).toBe('شروع یک داستان تازه پایان آن');
    expect(result.scenes.flatMap(s => s.segmentIds)).toEqual(result.segments.map(s => s.id));
    expect({ ...result, scenes: original.scenes, segments: original.segments }).toEqual(original);
  });

  it('groups complete segments when reducing scenes', () => {
    const smaller = { ...mix, imageCount: 0, motionCount: 0 };
    const plan = planNarration(original, smaller);
    expect(plan.groups).toEqual([original.segments]);
    expect(() => applyScenePlan(original, smaller, plan, original)).toThrow();
    expect(() => planNarration(original, { ...mix, imageCount: 10 })).toThrow();
  });

  it('round-trips optional episode duration and rejects invalid seconds', () => {
    const brief = { topic: 'موضوع', visualMix: mix };
    for (const targetDurationSec of [undefined, 40, 50]) {
      expect(EpisodeBriefSchema.parse({ ...brief, targetDurationSec }).targetDurationSec).toBe(targetDurationSec);
    }
    for (const targetDurationSec of [0, -1, 0.5]) {
      expect(EpisodeBriefSchema.safeParse({ ...brief, targetDurationSec }).success).toBe(false);
    }
  });
});
