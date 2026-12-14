import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { StudioContext } from '../queue/job-queue.js';

const execFileAsync = promisify(execFile);

export type QaStatus = 'pass' | 'warn' | 'fail';

export interface QaCheckItem {
  id: string;
  label: string;
  status: QaStatus;
  details: string;
}

export interface QaReport {
  episodeId: string;
  overallStatus: QaStatus;
  checkedAt: string;
  measured: {
    videoWidth?: number;
    videoHeight?: number;
    videoFps?: number;
    videoDurationSec?: number;
    loudnessLufs?: number | null;
    truePeakDbtp?: number | null;
    coverWidth?: number;
    coverHeight?: number;
  };
  checks: QaCheckItem[];
  visualAssetsToInspect: Array<{
    label: string;
    mimeType: string;
    url: string;
  }>;
}

async function ffprobeJson(filePath: string) {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_streams',
    '-show_format',
    filePath,
  ]);
  return JSON.parse(stdout) as {
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
    }>;
    format?: { duration?: string };
  };
}

async function measureLoudness(
  filePath: string,
  targetLufs: number
): Promise<{ inputI: number | null; inputTp: number | null }> {
  const { stderr } = await execFileAsync('ffmpeg', [
    '-hide_banner',
    '-nostats',
    '-i',
    filePath,
    '-af',
    `loudnorm=I=${targetLufs}:TP=-1:LRA=11:print_format=json`,
    '-f',
    'null',
    '-',
  ]);
  const matches = stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/g);
  if (!matches || matches.length === 0) {
    return { inputI: null, inputTp: null };
  }
  const parsed = JSON.parse(matches[matches.length - 1]) as {
    input_i?: string;
    input_tp?: string;
  };
  const iVal = Number(parsed.input_i);
  const tpVal = Number(parsed.input_tp);
  return {
    inputI: Number.isFinite(iVal) ? iVal : null,
    inputTp: Number.isFinite(tpVal) ? tpVal : null,
  };
}

function parseFrameRate(raw?: string): number | undefined {
  if (!raw) return undefined;
  if (raw.includes('/')) {
    const [num, den] = raw.split('/').map(Number);
    if (den && Number.isFinite(num / den)) return Math.round((num / den) * 100) / 100;
  }
  const v = Number(raw);
  return Number.isFinite(v) ? v : undefined;
}

export async function runEpisodeQa(
  ctx: StudioContext,
  episodeId: string,
  toMediaUrl: (storageKey: string) => string
): Promise<QaReport> {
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

  const checks: QaCheckItem[] = [];
  const measured: QaReport['measured'] = {};

  const artifacts = ctx.artifactsRepo.listCurrentByEpisode(episode.id);
  const videoArt = artifacts.find((a) => a.step === 'video');
  const audioArt = artifacts.find((a) => a.step === 'audio');
  const coverArt = artifacts.find((a) => a.step === 'cover');
  const script = ctx.episodesRepo.parseScript(episode);

  // 1. Video resolution, fps & codecs
  if (!videoArt || !ctx.storage.exists(videoArt.storageKey)) {
    checks.push({
      id: 'video_resolution_fps',
      label: 'رزولوشن و فریم‌ریت ویدیو',
      status: 'warn',
      details: 'فایل ویدیوی نهایی هنوز رندر نشده است.',
    });
  } else {
    const probe = await ffprobeJson(ctx.storage.resolveKey(videoArt.storageKey));
    const vStream = probe.streams?.find((s) => s.codec_type === 'video');
    const aStream = probe.streams?.find((s) => s.codec_type === 'audio');
    const fps = parseFrameRate(vStream?.r_frame_rate);
    const dur = probe.format?.duration ? Number(probe.format.duration) : undefined;

    measured.videoWidth = vStream?.width;
    measured.videoHeight = vStream?.height;
    measured.videoFps = fps;
    measured.videoDurationSec = dur !== undefined ? Number(dur.toFixed(2)) : undefined;

    const okSize = vStream?.width === 1080 && vStream?.height === 1920;
    const okFps = fps !== undefined && Math.abs(fps - 30) <= 0.1;
    const okAudio = Boolean(aStream);
    checks.push({
      id: 'video_resolution_fps',
      label: 'رزولوشن و فریم‌ریت ویدیو',
      status: okSize && okFps && okAudio ? 'pass' : 'fail',
      details: `${vStream?.width ?? '?'}×${vStream?.height ?? '?'} @ ${fps ?? '?'}fps · ویدیو: ${vStream?.codec_name ?? '?'} · صدا: ${aStream?.codec_name ?? 'ندارد'}`,
    });

    // 2. Video duration vs brand targetDurationSec
    const target = brand.profile.contentRules.targetDurationSec;
    if (dur !== undefined) {
      const within = dur >= target * 0.75 && dur <= target * 1.25;
      checks.push({
        id: 'video_duration',
        label: 'مدت زمان ویدیو نسبت به هدف برند',
        status: within ? 'pass' : 'warn',
        details: `${dur.toFixed(1)} ثانیه (هدف برند: ${target} ثانیه ±۲۵٪)`,
      });
    }
  }

  // 3. Loudness (-14 LUFS, TP <= -1 dBTP)
  const loudnessSource =
    videoArt && ctx.storage.exists(videoArt.storageKey)
      ? videoArt
      : audioArt && ctx.storage.exists(audioArt.storageKey)
        ? audioArt
        : null;

  if (!loudnessSource) {
    checks.push({
      id: 'audio_loudness',
      label: 'بلندی صدا (LUFS)',
      status: 'warn',
      details: 'فایل صدا یا ویدیو برای اندازه‌گیری LUFS موجود نیست.',
    });
  } else {
    const targetLufs = brand.profile.audio.loudnessLufs;
    const { inputI, inputTp } = await measureLoudness(
      ctx.storage.resolveKey(loudnessSource.storageKey),
      targetLufs
    );
    measured.loudnessLufs = inputI;
    measured.truePeakDbtp = inputTp;

    if (inputI === null) {
      checks.push({
        id: 'audio_loudness',
        label: 'بلندی صدا (LUFS)',
        status: 'warn',
        details: 'صدا بی‌صدا (Silence) یا غیرقابل اندازه‌گیری بود.',
      });
    } else {
      const okLufs = Math.abs(inputI - targetLufs) <= 2.5;
      const okTp = inputTp === null || inputTp <= -0.5;
      checks.push({
        id: 'audio_loudness',
        label: 'بلندی صدا (LUFS)',
        status: okLufs && okTp ? 'pass' : 'warn',
        details: `${inputI.toFixed(1)} LUFS (هدف: ${targetLufs} LUFS) · True Peak: ${inputTp !== null ? inputTp.toFixed(1) : '?'} dBTP`,
      });
    }
  }

  // 4. Cover PNG check
  if (!coverArt || !ctx.storage.exists(coverArt.storageKey)) {
    checks.push({
      id: 'cover_resolution',
      label: 'کاور رندرشده (9:16)',
      status: 'warn',
      details: 'فایل cover.png هنوز رندر نشده است.',
    });
  } else {
    const probe = await ffprobeJson(ctx.storage.resolveKey(coverArt.storageKey));
    const vStream = probe.streams?.find((s) => s.codec_type === 'video');
    measured.coverWidth = vStream?.width;
    measured.coverHeight = vStream?.height;
    const ok = vStream?.width === 1080 && vStream?.height === 1920;
    checks.push({
      id: 'cover_resolution',
      label: 'کاور رندرشده (9:16)',
      status: ok ? 'pass' : 'fail',
      details: `${vStream?.width ?? '?'}×${vStream?.height ?? '?'} (${vStream?.codec_name ?? '?'})`,
    });
  }

  // 5. Caption & hashtags count
  const hashtags: string[] = episode.hashtagsJson ? JSON.parse(episode.hashtagsJson) : [];
  const caption = (episode.caption ?? script?.caption ?? '').trim();
  const maxTags = brand.profile.contentRules.maxHashtags;
  const okCaption = caption.length > 0 && hashtags.length <= maxTags;
  checks.push({
    id: 'caption_hashtags',
    label: 'کپشن و سقف هشتگ‌ها',
    status: okCaption ? 'pass' : 'fail',
    details: `طول کپشن: ${caption.length} کاراکتر · تعداد هشتگ: ${hashtags.length} از حداکثر ${maxTags}`,
  });

  // 6. Forbidden mentions scan
  const forbiddenFound: string[] = [];
  const buckets = [
    caption,
    ...hashtags,
    ...(script?.segments.map((s) => s.text) ?? []),
    ...(script?.scenes.map((sc) => sc.onScreenText ?? '') ?? []),
  ];
  for (const term of brand.profile.contentRules.forbiddenMentions) {
    const needle = term.trim().toLowerCase();
    if (!needle) continue;
    if (buckets.some((b) => b.toLowerCase().includes(needle))) {
      forbiddenFound.push(term);
    }
  }
  checks.push({
    id: 'forbidden_mentions',
    label: 'بررسی عبارت‌های ممنوعه',
    status: forbiddenFound.length === 0 ? 'pass' : 'fail',
    details:
      forbiddenFound.length === 0
        ? 'هیچ عبارت ممنوعه‌ای یافت نشد.'
        : `عبارت‌های ممنوعه یافت شدند: ${forbiddenFound.join('، ')}`,
  });

  // 7. Visual AI-text inspection reminder
  const visualAssetsToInspect = artifacts
    .filter((a) => a.step === 'assets' && (a.mimeType.startsWith('image/') || a.mimeType.startsWith('video/')))
    .map((a) => ({
      label: a.shotKey ?? a.storageKey.split('/').pop() ?? 'asset',
      mimeType: a.mimeType,
      url: toMediaUrl(a.storageKey),
    }));

  checks.push({
    id: 'visual_ai_text_review',
    label: 'بازبینی چشمی تصاویر/ویدیوهای AI',
    status: 'warn',
    details:
      'بازبینی چشمی: مطمئن شوید هوش مصنوعی متن ناخواسته یا غلط املایی روی تصاویر/ویدیوهای خام قرار نداده باشد.',
  });

  const overallStatus: QaStatus = checks.some((c) => c.status === 'fail')
    ? 'fail'
    : checks.some((c) => c.status === 'warn')
      ? 'warn'
      : 'pass';

  return {
    episodeId: episode.id,
    overallStatus,
    checkedAt: new Date().toISOString(),
    measured,
    checks,
    visualAssetsToInspect,
  };
}
