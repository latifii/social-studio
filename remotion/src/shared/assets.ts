import { staticFile } from 'remotion';

/**
 * Resolves an asset reference for Remotion:
 * - http(s)://, data:, blob:, and root-relative /api/... URLs are returned verbatim
 *   (critical for Studio's live @remotion/player preview served via /api/storage/<nonce>/...).
 * - Relative public keys (e.g. "fonts/Vazirmatn-400.woff2") are resolved via staticFile().
 */
export function resolveAssetUrl(src: string): string {
  if (!src) return '';
  if (/^(https?:\/\/|data:|blob:|\/api\/)/i.test(src)) {
    return src;
  }
  return staticFile(src.replace(/^\/+/, ''));
}

/**
 * Returns true only for real video container extensions supported by Remotion's
 * OffthreadVideo compositor (avoids crashing with "Decoder not found" if an
 * image/webp thumbnail is ever assigned to a clip scene).
 */
export function isVideoAssetKey(src?: string | null): boolean {
  if (!src) return false;
  const clean = src.split(/[?#]/)[0].toLowerCase();
  return /\.(mp4|mov|webm|mkv|m4v)$/.test(clean);
}
