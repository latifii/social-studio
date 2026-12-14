export const NORMALIZER_VERSION = '1.0.0';

const PERSIAN_DIGITS_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const TEENS = [
  'ده',
  'یازده',
  'دوازده',
  'سیزده',
  'چهارده',
  'پانزده',
  'شانزده',
  'هفده',
  'هجده',
  'نوزده',
];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = [
  '',
  'صد',
  'دویست',
  'سیصد',
  'چهارصد',
  'پانصد',
  'ششصد',
  'هفتصد',
  'هشتصد',
  'نهصد',
];

function threeDigitsToPersian(n: number): string {
  if (n === 0) return '';
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(HUNDREDS[h]);
  if (rem >= 10 && rem < 20) {
    parts.push(TEENS[rem - 10]);
  } else {
    const t = Math.floor(rem / 10);
    const o = rem % 10;
    if (t > 0) parts.push(TENS[t]);
    if (o > 0) parts.push(ONES[o]);
  }
  return parts.join(' و ');
}

export function integerToPersianWords(num: number): string {
  if (!Number.isFinite(num)) return String(num);
  if (num === 0) return 'صفر';
  if (num < 0) return `منفی ${integerToPersianWords(-num)}`;

  const scales = ['', 'هزار', 'میلیون', 'میلیارد'];
  const chunks: string[] = [];
  let n = Math.floor(num);
  let scaleIdx = 0;

  while (n > 0 && scaleIdx < scales.length) {
    const group = n % 1000;
    if (group > 0) {
      const words = threeDigitsToPersian(group);
      const scale = scales[scaleIdx];
      if (scaleIdx === 1 && group === 1) {
        chunks.unshift('هزار');
      } else {
        chunks.unshift(scale ? `${words} ${scale}` : words);
      }
    }
    n = Math.floor(n / 1000);
    scaleIdx++;
  }
  return chunks.join(' و ');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Normalizes Persian narration text prior to TTS:
 * 1. Normalizes Arabic Yeh/Kaf and whitespace
 * 2. Applies brand pronunciation dictionary
 * 3. Expands numbers (including Persian/Arabic digits & comma-separated integers) into Persian words
 * 4. Standardizes ZWNJ (نیم‌فاصله) for common prefixes/suffixes (می‌, نمی‌, ها, های)
 * 5. Tidies punctuation pauses
 */
export function normalizePersianForTts(
  text: string,
  pronunciation: Record<string, string> = {}
): string {
  let out = text
    .replace(/\u064A/g, '\u06CC') // ي -> ی
    .replace(/\u0643/g, '\u06A9') // ك -> ک
    .replace(/[۰-۹٠-٩]/g, (d) => PERSIAN_DIGITS_MAP[d] ?? d);

  // Apply brand pronunciation dictionary (longest keys first)
  const entries = Object.entries(pronunciation).sort((a, b) => b[0].length - a[0].length);
  for (const [term, replacement] of entries) {
    if (!term.trim()) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'giu');
    out = out.replace(re, replacement);
  }

  // Convert percentage like 25% -> ۲۵ درصد -> بیست و پنج درصد
  out = out.replace(/(\d+(?:\.\d+)?)\s*%/g, '$1 درصد');

  // Convert integer and decimal numbers to Persian words
  out = out.replace(/\b\d{1,3}(?:,\d{3})+\b|\b\d+(?:\.\d+)?\b/g, (raw) => {
    const clean = raw.replace(/,/g, '');
    if (clean.includes('.')) {
      const [intPart, decPart] = clean.split('.');
      const intWords = integerToPersianWords(Number(intPart));
      const decWords = decPart
        .split('')
        .map((d) => integerToPersianWords(Number(d)))
        .join(' ');
      return `${intWords} ممیز ${decWords}`;
    }
    const val = Number(clean);
    if (val > 999_999_999_999) return raw;
    return integerToPersianWords(val);
  });

  // Normalize half-space (ZWNJ = \u200C) for common prefixes and plural suffixes
  out = out
    .replace(/(?<![\p{L}\p{N}\u200C])(ن?می)\s+(?=[آ-ی])/gu, '$1\u200C')
    .replace(/([آ-ی])\s+(های?ی?|تر(?:ین)?)(?![\p{L}\p{N}\u200C])/gu, '$1\u200C$2');

  // Tidy punctuation pauses for cleaner TTS prosody
  out = out
    .replace(/\.{3,}/g, '… ')
    .replace(/\s*([،؛؟!.:])\s*/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();

  return out;
}
