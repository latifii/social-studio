import { staticFile } from 'remotion';

/**
 * Resolves an asset reference for Remotion:
 * - http(s):// URLs (e.g. from the studio local asset server) are returned verbatim.
 * - Relative keys are resolved via Remotion's staticFile().
 */
export function resolveAssetUrl(src: string): string {
  if (/^https?:\/\//i.test(src) || /^data:/i.test(src)) {
    return src;
  }
  return staticFile(src.replace(/^\/+/, ''));
}
