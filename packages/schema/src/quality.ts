import type { CaptionWord } from './render-props';

// Coordinates are in the 1080 × 1920 composition, before player scaling.
export const REEL_LIMITS = { top: 269, bottom: 1248, inset: 60 };
export const COVER_LIMITS = { top: 240, bottom: 1680, inset: 0 };

export type LayoutAudit = {
  frames: number;
  outsideMs?: number;
  captionOutsideMs?: number;
  collisionMs?: number;
};

export function captionGroups(words: CaptionWord[]) {
  const groups: CaptionWord[][] = [];
  for (const word of words) {
    const last = groups.at(-1);
    if (last && last[0].segmentId === word.segmentId && last.length < 5 &&
        word.startMs - last[last.length - 1].endMs < 500 &&
        last.reduce((n, w) => n + w.text.length + 1, word.text.length) <= 35) {
      last.push(word);
    } else {
      groups.push([word]);
    }
  }
  return groups;
}
