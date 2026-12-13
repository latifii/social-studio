import { loadFont } from '@remotion/google-fonts/Vazirmatn';

const { fontFamily } = loadFont('normal', {
  weights: ['400', '700', '900'],
  subsets: ['arabic', 'latin'],
});

export const FONT_FAMILY = fontFamily;

export const COLORS = {
  bgDark: '#0C0E14',
  bgCard: 'rgba(14, 17, 25, 0.84)',
  bgCardLight: 'rgba(255, 252, 245, 0.94)',
  gold: '#F5B73B',
  goldGlow: 'rgba(245, 183, 59, 0.35)',
  coral: '#FF4757',
  coralGlow: 'rgba(255, 71, 87, 0.35)',
  emerald: '#2ED573',
  emeraldGlow: 'rgba(46, 213, 115, 0.35)',
  cream: '#FAF6EE',
  muted: '#9AA3B2',
  border: 'rgba(255, 255, 255, 0.14)',
};
