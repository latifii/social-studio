import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CaptionWordSchema, hashCanonical, type LayoutAudit } from '@studio/schema';
import { z } from 'zod';
import { blackFrames, checkSync, subtitleChecks, textBounds } from './output-checks.js';
import type { StudioContext } from '../queue/job-queue.js';

const execFileAsync = promisify(execFile);

export type QaStatus = 'pass' | 'warn' | 'fail';

export interface QaCheckItem {
  id: string;
  label: string;
  status: QaStatus;
  details: string;
}

export interface QaReport {
  fingerprint: string;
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
      avg_frame_rate?: string;
      start_time?: string;
      duration?: string;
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
    '-vn',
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
  const fingerprint = qaFingerprint(ctx, episodeId);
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
      status: 'fail',
      details: 'فایل ویدیوی نهایی هنوز رندر نشده است.',
    });
  } else {
    const file = ctx.storage.resolveKey(videoArt.storageKey);
    const probe = await ffprobeJson(file).catch(() => ({ streams: [], format: { duration: '' } }));

    const vStream = probe.streams?.find((s) => s.codec_type === 'video');
    const aStream = probe.streams?.find((s) => s.codec_type === 'audio');
    const fps = parseFrameRate(vStream?.avg_frame_rate) ?? parseFrameRate(vStream?.r_frame_rate);
    const dur = probe.format?.duration ? Number(probe.format.duration) : undefined;

    measured.videoWidth = vStream?.width;
    measured.videoHeight = vStream?.height;
    measured.videoFps = fps;
    measured.videoDurationSec = dur !== undefined ? Number(dur.toFixed(2)) : undefined;

    const okSize = vStream?.width === 1080 && vStream?.height === 1920;
    const okFps = fps !== undefined && Math.abs(fps - 30) <= 0.1;
    const okAudio = aStream?.codec_name === 'aac';
    let narrationMs: number | undefined;
    if (audioArt && ctx.storage.exists(audioArt.storageKey)) {
      const source = await ffprobeJson(ctx.storage.resolveKey(audioArt.storageKey)).catch(() => null);
      const length = Number(source?.streams?.find(s => s.codec_type === 'audio')?.duration ?? source?.format?.duration);
      if (length > 0) narrationMs = length * 1000;
      else checks.push({ id: 'narration', label: 'مدت نریشن', status: 'warn', details: 'اندازه‌گیری فایل نریشن ممکن نشد.' });
    }
    checks.push(checkSync(vStream, aStream, narrationMs));
    if (vStream) {
      checks.push(await blackFrames(file).catch((): QaCheckItem => ({
        id: 'black_frames', label: 'رمزگشایی ویدیو', status: 'fail',
        details: 'خواندن فریم‌ها با FFmpeg کامل نشد. سلامت ویدیو را بررسی کنید.',
      })));
    }

    checks.push({
      id: 'video_resolution_fps',
      label: 'رزولوشن و فریم‌ریت ویدیو',
      status: okSize && okFps && okAudio && vStream?.codec_name === 'h264' ? 'pass' : 'fail',
      details: `${vStream?.width ?? '?'}×${vStream?.height ?? '?'} @ ${fps ?? '?'}fps · ویدیو: ${vStream?.codec_name ?? '?'} · صدا: ${aStream?.codec_name ?? 'ندارد'}`,
    });

    // 2. Video duration vs brand targetDurationSec
    const target = ctx.episodesRepo.parseBrief(episode)?.targetDurationSec ?? brand.profile.contentRules.targetDurationSec;
    if (dur !== undefined) {
      const within = dur >= target * 0.75 && dur <= target * 1.25;
      checks.push({
        id: 'video_duration',
        label: 'مدت زمان ویدیو نسبت به هدف اپیزود',
        status: within ? 'pass' : 'warn',
        details: `${dur.toFixed(1)} ثانیه (هدف اپیزود: ${target} ثانیه ±۲۵٪)`,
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
    ).catch(() => ({ inputI: null, inputTp: null }));
    measured.loudnessLufs = inputI;
    measured.truePeakDbtp = inputTp;

    if (inputI === null) {
      checks.push({
        id: 'audio_loudness',
        label: 'بلندی صدا (LUFS)',
        status: videoArt ? 'fail' : 'warn',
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
      status: 'fail',
      details: 'فایل cover.png هنوز رندر نشده است.',
    });
  } else {
    const probe = await ffprobeJson(ctx.storage.resolveKey(coverArt.storageKey)).catch(() => ({ streams: [] }));
    const vStream = probe.streams?.find((s) => s.codec_type === 'video');
    measured.coverWidth = vStream?.width;
    measured.coverHeight = vStream?.height;
    const ok = vStream?.codec_name === 'png' && vStream?.width === 1080 && vStream?.height === 1920;
    checks.push({
      id: 'cover_resolution',
      label: 'کاور رندرشده (9:16)',
      status: ok ? 'pass' : 'fail',
      details: `${vStream?.width ?? '?'}×${vStream?.height ?? '?'} (${vStream?.codec_name ?? '?'})`,
    });
  }

  for (const art of [videoArt, coverArt]) {
    if (!art) continue;
    const layout = art.jobId ? ctx.settingsRepo.get<LayoutAudit | undefined>('layout:' + art.jobId, undefined) : undefined;
    checks.push(textBounds(layout, art.step === 'cover'));
  }

  const timestamps = artifacts.find(a => a.step === 'timestamps');
  const words = timestamps && ctx.storage.exists(timestamps.storageKey)
    ? await ctx.storage.readBuffer(timestamps.storageKey).then(buf =>
      z.array(CaptionWordSchema).min(1).parse(JSON.parse(buf.toString()))).catch(() => null)
    : null;
  if (words) {
    checks.push(...subtitleChecks(words, measured.videoDurationSec === undefined ? undefined : measured.videoDurationSec * 1000));
  } else {
    checks.push({ id: 'subtitle_timing', label: 'زمان‌بندی زیرنویس', status: timestamps ? 'fail' : 'warn',
      details: timestamps ? 'فایل زمان‌بندی خالی، نامعتبر یا حذف شده است.' : 'فایل زمان‌بندی برای بررسی موجود نیست.' });
  }
  const outdated = ctx.stepsRepo.listByEpisode(episodeId)
    .filter(s => ['video','cover','timestamps'].includes(s.step) && ['failed','stale','running'].includes(s.status));
  if (outdated.length) checks.push({ id: 'outdated', label: 'اعتبار نسخهٔ خروجی', status: 'fail',
    details: 'این مراحل باید تکمیل یا دوباره اجرا شوند: ' + outdated.map(s => s.step).join('، ') });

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
    ...(words ? [words.map(w => w.text).join(' ')] : []),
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

  const report: QaReport = {
    fingerprint,
    episodeId: episode.id,
    overallStatus,
    checkedAt: new Date().toISOString(),
    measured,
    checks,
    visualAssetsToInspect,
  };
  if (qaFingerprint(ctx, episodeId) !== fingerprint) throw new QualityError('ورودی‌ها تغییر کردند. کنترل کیفیت را دوباره اجرا کنید.');
  // Session-specific media URLs must not be persisted.
  ctx.settingsRepo.set('qa:' + episodeId, { ...report, visualAssetsToInspect: [] });
  ctx.eventBus?.emit({ type: 'episode:updated', episodeId });
  return report;
}

export class QualityError extends Error {
  readonly statusCode = 409;
}

function qaFingerprint(ctx: StudioContext, id: string) {
  const ep = ctx.episodesRepo.getById(id);
  const files = ctx.artifactsRepo.listCurrentByEpisode(id)
    .filter(a => a.step !== 'package').map(a => a.id).sort();
  const states = ctx.stepsRepo.listByEpisode(id).filter(s => ['video','cover','timestamps'].includes(s.step))
    .map(s => s.step + ':' + s.status).sort();
  return hashCanonical({ files, states, script: ep?.scriptHash, caption: ep?.caption,
    hashtags: ep?.hashtagsJson, brand: ep?.brandVersionId, cover: ep?.coverPropsJson });
}

export function latestQa(ctx: StudioContext, id: string) {
  const report = ctx.settingsRepo.get<QaReport | null>('qa:' + id, null);
  return report && report.fingerprint === qaFingerprint(ctx, id) ? report : null;
}

export function requireQuality(ctx: StudioContext, id: string, report: QaReport) {
  if (report.episodeId !== id || report.fingerprint !== qaFingerprint(ctx, id)) {
    throw new QualityError('خروجی تغییر کرده است. بررسی کیفیت را تکرار کنید.');
  }
  if (report.overallStatus === 'fail') {
    throw new QualityError('ساخت بسته متوقف شد. ' +
      report.checks.filter(c => c.status === 'fail').map(c => c.label).join('، '));
  }
  return report;
}
