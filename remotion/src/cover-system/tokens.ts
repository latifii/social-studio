import { loadFont as loadVazirmatn } from '@remotion/google-fonts/Vazirmatn';
import { loadFont as loadLalezar } from '@remotion/google-fonts/Lalezar';

const { fontFamily: vazirFamily } = loadVazirmatn('normal', {
  weights: ['700', '800', '900'],
  subsets: ['arabic', 'latin'],
});

const { fontFamily: lalezarFamily } = loadLalezar('normal', {
  weights: ['400'],
  subsets: ['arabic', 'latin'],
});

export const COVER_FONT = vazirFamily;
export const COVER_DISPLAY_FONT = lalezarFamily;

/**
 * Official @bugezehn («باگ ذهن») Instagram Reels Cover Design Tokens
 * Sampled directly from the page's established visual identity for 100% grid consistency.
 */
export const COVER_COLORS = {
  /** Signature warm cream paper backdrop */
  cream: '#FAE7CE',
  creamLight: '#FCEBD5',
  creamWarm: '#F6DFC1',

  /** Heavy charcoal ink for main hook headlines & brand footer */
  ink: '#17171A',

  /** Signature cobalt blue for hand-torn paper cognitive bias strip */
  cobalt: '#093B8D',
  cobaltLight: '#104AA6',
  cobaltDeep: '#062C6B',

  /** Primary accent — terracotta red for high-tension / trap / paradox hook words */
  terracotta: '#BE3723',

  /** Secondary accent — warm ochre gold for money / time / social hook words */
  ochre: '#D6941E',

  /** Warm off-white text on torn cobalt strip */
  paperWhite: '#FAF5EC',
} as const;

export type HighlightTone = 'terracotta' | 'ochre' | 'cobalt';

export const HIGHLIGHT_HEX: Record<HighlightTone, string> = {
  terracotta: COVER_COLORS.terracotta,
  ochre: COVER_COLORS.ochre,
  cobalt: COVER_COLORS.cobalt,
};

/**
 * Instagram 2026 Safe-Zone Geometry (1080 × 1920 full Reels canvas)
 * - Reels Tab shows full 9:16 (~1080×1920)
 * - Main Profile Grid shows center 3:4 (1080×1440, y: 240..1680)
 * - Legacy Square / Share previews show center 1:1 (1080×1080, y: 420..1500)
 */
export const COVER_LAYOUT = {
  width: 1080,
  height: 1920,
  /** Horizontal safe margin for text */
  sidePadding: 54,
  /** Top offset of the headline block — matches @bugezehn existing Reels grid rhythm */
  headlineTop: 108,
  /** Vertical gap between 2-line headline and torn blue paper strip */
  headlineToBadgeGap: 18,
  /** Safe bottom offset for «باگ ذهن» footer (clears Instagram's bottom-left view counter) */
  footerBottom: 40,
  /** Profile 3:4 crop window */
  grid3x4Top: 240,
  grid3x4Bottom: 1680,
} as const;
