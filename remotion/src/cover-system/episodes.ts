import { BugezehnCoverProps } from './BugezehnCover';

/**
 * Central Registry of @bugezehn («باگ ذهن») Episode Covers.
 * To add a new episode cover, add one entry here and register its <Still> in Root.tsx
 * (or render directly via --props).
 */
export const EPISODE_COVERS: Record<string, BugezehnCoverProps> = {
  ep01: {
    episodeNumber: 1,
    line1: 'ارزون‌ترش بود',
    line2: 'چرا گرون‌تر خریدی؟',
    highlightText: 'گرون‌تر',
    highlightTone: 'terracotta',
    biasName: 'اثر طعمه',
    artworkSrc: 'assets/cover-art-ep01.jpg',
    artworkScale: 1.15,
    artworkOffsetY: 0,
    artworkOriginY: '96%',
    brandFooter: 'باگ ذهن',
  },
};
