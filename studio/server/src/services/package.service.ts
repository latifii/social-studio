import { computePackageInputHash, sha256Hex } from '@studio/schema';
import { QualityError, requireQuality, runEpisodeQa, type QaReport } from './qa.service.js';
import type { StudioContext } from '../queue/job-queue.js';
import { createZipBuffer } from './zip.js';

export interface PackageBuildResult {
  inputHash: string;
  cached: boolean;
  captionStorageKey: string;
  zipStorageKey: string;
  zipSizeBytes: number;
  zipSha256: string;
}

export function formatCaptionTxt(caption: string, hashtags: string[]): string {
  const cleanCaption = caption.trim();
  const formattedTags = hashtags
    .map((h) => h.trim())
    .filter(Boolean)
    .map((h) => (h.startsWith('#') ? h : `#${h}`))
    .join(' ');
  return formattedTags ? `${cleanCaption}\n\n${formattedTags}\n` : `${cleanCaption}\n`;
}

export async function buildEpisodePackage(
  ctx: StudioContext,
  episodeId: string,
  options: { jobId?: string | null; force?: boolean; report?: QaReport } = {}
): Promise<PackageBuildResult> {
  const episode = ctx.episodesRepo.getById(episodeId);
  if (!episode) {
    const err = new Error(`Episode "${episodeId}" not found`) as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  const brand = ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
  if (!brand) {
    const err = new Error('Brand version not found') as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  const report = requireQuality(ctx, episodeId, options.report ?? await runEpisodeQa(ctx, episodeId, k => k));
  const videoArt = ctx.artifactsRepo.getCurrent(episode.id, 'video');
  if (!videoArt || !ctx.storage.exists(videoArt.storageKey)) {
    const err = new Error('Cannot build export package: rendered final.mp4 is missing') as Error & {
      statusCode?: number;
    };
    err.statusCode = 409;
    throw err;
  }

  const coverArt = ctx.artifactsRepo.getCurrent(episode.id, 'cover');
  if (!coverArt || !ctx.storage.exists(coverArt.storageKey)) {
    const err = new Error('Cannot build export package: rendered cover.png is missing') as Error & {
      statusCode?: number;
    };
    err.statusCode = 409;
    throw err;
  }

  const script = ctx.episodesRepo.parseScript(episode);
  const hashtags: string[] = episode.hashtagsJson
    ? JSON.parse(episode.hashtagsJson)
    : script?.hashtags ?? [];
  const captionBody = episode.caption ?? script?.caption ?? episode.title;
  const captionTxt = formatCaptionTxt(captionBody, hashtags);
  const captionSha256 = sha256Hex(Buffer.from(captionTxt, 'utf8'));

  const inputHash = computePackageInputHash({
    videoSha256: videoArt.sha256,
    coverSha256: coverArt.sha256,
    captionSha256,
  });

  const epBase = `brands/${brand.slug}/episodes/${episode.slug}/out`;
  const captionStorageKey = `${epBase}/caption.txt`;
  const zipStorageKey = `${epBase}/export-bundle.zip`;

  const [videoBuf, coverBuf] = await Promise.all([
    ctx.storage.readBuffer(videoArt.storageKey), ctx.storage.readBuffer(coverArt.storageKey),
  ]);
  if (sha256Hex(videoBuf) !== videoArt.sha256 || sha256Hex(coverBuf) !== coverArt.sha256) {
    throw new QualityError('فایل‌های خروجی تغییر کرده‌اند. نسخهٔ نهایی را دوباره رندر کنید.');
  }
  requireQuality(ctx, episodeId, report);
  const existingZip = ctx.artifactsRepo.getCurrent(episode.id, 'package');
  if (
    !options.force &&
    existingZip &&
    existingZip.inputHash === inputHash &&
    ctx.storage.exists(zipStorageKey) &&
    ctx.storage.exists(captionStorageKey)
  ) {
    return {
      inputHash,
      cached: true,
      captionStorageKey,
      zipStorageKey,
      zipSizeBytes: existingZip.sizeBytes,
      zipSha256: existingZip.sha256,
    };
  }

  await ctx.storage.putText(captionStorageKey, captionTxt);


  const zipBuf = createZipBuffer([
    { name: 'final.mp4', data: videoBuf },
    { name: 'cover.png', data: coverBuf },
    { name: 'caption.txt', data: Buffer.from(captionTxt, 'utf8') },
  ]);

  const zipMeta = await ctx.storage.putBuffer(zipStorageKey, zipBuf);
  if (options.jobId && ctx.jobsRepo.getById(options.jobId)?.status !== 'running') {
    throw new Error('Package job cancelled');
  }
  requireQuality(ctx, episodeId, report);
  ctx.artifactsRepo.registerArtifact({
    episodeId: episode.id,
    step: 'package',
    storageKey: zipMeta.storageKey,
    sha256: zipMeta.sha256,
    mimeType: 'application/zip',
    sizeBytes: zipMeta.sizeBytes,
    inputHash,
    jobId: options.jobId ?? null,
  });

  ctx.stepsRepo.markStep(episode.id, 'package', 'done', inputHash, null);
  ctx.eventBus?.emit({ type: 'episode:updated', episodeId: episode.id, step: 'package' });

  return {
    inputHash,
    cached: false,
    captionStorageKey,
    zipStorageKey,
    zipSizeBytes: zipMeta.sizeBytes,
    zipSha256: zipMeta.sha256,
  };
}
