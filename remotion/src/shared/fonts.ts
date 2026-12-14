import { loadFont } from '@remotion/fonts';
import { staticFile } from 'remotion';

let loadedPromise: Promise<void> | null = null;

const FONT_DEFINITIONS: Array<{
  family: string;
  weight: string;
  file: string;
}> = [
  { family: 'Vazirmatn', weight: '400', file: 'fonts/Vazirmatn-400.woff2' },
  { family: 'Vazirmatn', weight: '700', file: 'fonts/Vazirmatn-700.woff2' },
  { family: 'Vazirmatn', weight: '800', file: 'fonts/Vazirmatn-800.woff2' },
  { family: 'Vazirmatn', weight: '900', file: 'fonts/Vazirmatn-900.woff2' },
  { family: 'Vazirmatn', weight: '400', file: 'fonts/Vazirmatn-latin-400.woff2' },
  { family: 'Vazirmatn', weight: '700', file: 'fonts/Vazirmatn-latin-700.woff2' },
  { family: 'Vazirmatn', weight: '900', file: 'fonts/Vazirmatn-latin-900.woff2' },
  { family: 'Lalezar', weight: '400', file: 'fonts/Lalezar-400.woff2' },
  { family: 'Lalezar', weight: '400', file: 'fonts/Lalezar-latin-400.woff2' },
  { family: 'Rubik', weight: '400', file: 'fonts/Rubik-400.woff2' },
  { family: 'Rubik', weight: '700', file: 'fonts/Rubik-700.woff2' },
  { family: 'Rubik', weight: '900', file: 'fonts/Rubik-900.woff2' },
  { family: 'Rubik', weight: '700', file: 'fonts/Rubik-latin-700.woff2' },
  { family: 'Rubik', weight: '900', file: 'fonts/Rubik-latin-900.woff2' },
];

export function loadLocalFonts(): Promise<void> {
  if (!loadedPromise) {
    loadedPromise = Promise.all(
      FONT_DEFINITIONS.map((def) =>
        loadFont({
          family: def.family,
          url: staticFile(def.file),
          weight: def.weight,
          style: 'normal',
        })
      )
    ).then(() => undefined);
  }
  return loadedPromise;
}

// Kick off loading immediately when imported inside Remotion browser context
if (typeof window !== 'undefined') {
  void loadLocalFonts();
}

export function getFontFamily(name: string): string {
  const clean = name.trim();
  if (!clean) return 'Vazirmatn, sans-serif';
  if (clean === 'Vazirmatn') return 'Vazirmatn, sans-serif';
  return `${clean}, Vazirmatn, sans-serif`;
}
