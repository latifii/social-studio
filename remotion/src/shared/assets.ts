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
