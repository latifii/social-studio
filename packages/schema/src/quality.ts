import type { CaptionWord, VideoProps, VideoScene } from './render-props';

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
    if (last && !last.at(-1)?.pageBreakAfter && last[0].segmentId === word.segmentId && last.length < 5 &&
        word.startMs - last[last.length - 1].endMs < 500 &&
        last.reduce((n, w) => n + w.text.length + 1, word.text.length) <= 35) {
      last.push(word);
    } else {
      groups.push([word]);
    }
  }
  return groups;
}

type PlacementScene = Pick<VideoScene, 'kind' | 'faceScan' | 'overlayBadge'>;

// Score the full subtitle strip. Padding covers the zoom/pan of still images.
export function chooseCaptionPosition(scene: PlacementScene, captions: VideoProps['brand']['captions'], listicle: boolean) {
  const preferred = captions.position;
  const bands = scene.faceScan?.bands ?? [];
  if (!bands.length || (scene.kind !== 'clip' && scene.kind !== 'still')) return preferred;
  const height = Math.ceil((captions.fontSize ?? 40) * ( (captions.fontSize ?? 40) > 46 ? 2.9 : 1.45)) + 48;
  const upper = REEL_LIMITS.top + (listicle || scene.overlayBadge ? 136 : 24);
  const lower = REEL_LIMITS.bottom - 24 + (captions.lowerOffset ?? 0);
  const margin = scene.kind === 'still' ? 120 : 70;
  const starts = { 'lower-third': lower - height, center: Math.round(1920 * 0.46), 'upper-third': upper };
  function overlap(position: keyof typeof starts) {
    const y = starts[position];
    return bands.reduce((total, b) => total + Math.max(0,
      Math.min(y + height, b.bottom + margin) - Math.max(y, b.top - margin)), 0);
  }
  const choices = [preferred, 'lower-third', 'upper-third', 'center'] as const;
  return choices.reduce((best, next) => overlap(next) < overlap(best) ? next : best, preferred);
}
