import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expectedVideoMs, captionGroups, type CaptionWord, type LayoutAudit } from '@studio/schema';
import type { QaCheckItem } from './qa.service.js';

const run = promisify(execFile);
const seconds = (ms: number) => (ms / 1000).toFixed(2) + ' ثانیه';

export async function blackFrames(file: string): Promise<QaCheckItem> {
  const { stderr } = await run('ffmpeg', [
    '-nostdin', '-hide_banner', '-nostats', '-xerror', '-i', file, '-map', '0:v:0', '-an',
    '-vf', 'blackdetect=d=0:pic_th=0.99:pix_th=0.04', '-f', 'null', '-',
  ], { timeout: 180_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
  const spans = Array.from(stderr.matchAll(/black_start:([\d.e+-]+) black_end:([\d.e+-]+) black_duration:([\d.e+-]+)/g),
    m => ({ start: Number(m[1]), end: Number(m[2]), duration: Number(m[3]) }));
  const longest = Math.max(0, ...spans.map(s => s.duration));
  const times = spans.sort((a,b) => b.duration - a.duration).slice(0, 4)
    .map(s => s.start.toFixed(2) + ' تا ' + s.end.toFixed(2)).join('، ');
  return {
    id: 'black_frames', label: 'فریم‌های سیاه',
    status: longest >= 1 ? 'fail' : spans.length ? 'warn' : 'pass',
    details: spans.length ? `${spans.length} بازهٔ سیاه، بر حسب ثانیه: ${times}. یک ثانیه یا بیشتر مانع خروجی است.`
      : 'فریمی با حداقل ۹۹٪ پیکسل سیاه پیدا نشد.',
  };
}

type Stream = { duration?: string; start_time?: string };
export function checkSync(video?: Stream, audio?: Stream, narrationMs?: number): QaCheckItem {
  const label = 'هماهنگی زمانی صدا و تصویر';
  const id = 'av_sync';
  if (!audio || !video) return { id, label, status: 'fail', details: 'یکی از مسیرهای صدا یا تصویر وجود ندارد.' };
  const v = Number(video.duration), a = Number(audio.duration);
  const start = Number(video.start_time ?? 0) - Number(audio.start_time ?? 0);
  if (!(v > 0 && a > 0 && Number.isFinite(start))) {
    return { id, label, status: 'warn', details: 'زمان مسیرها قابل اندازه‌گیری نیست.' };
  }
  // Remotion adds a deliberate tail. The audio track may be padded to the video end.
  const expected = narrationMs == null ? v : expectedVideoMs(narrationMs) / 1000;
  const drift = Math.min(Math.abs(v - a + start),
    narrationMs == null ? Infinity : Math.abs(narrationMs / 1000 - a + start));
  const narration = Math.abs(v - expected);
  const delta = Math.round(Math.max(Math.abs(start), drift, narration) * 1000);
  return { id, label, status: delta > 250 ? 'fail' : delta > 80 ? 'warn' : 'pass',
    details: `اختلاف شروع ${Math.round(Math.abs(start)*1000)} و پایان ${Math.round(drift*1000)} میلی‌ثانیه` +
      (narrationMs == null ? '' : ` · اختلاف با مدت برنامه‌ریزی‌شده ${Math.round(narration*1000)} میلی‌ثانیه`) };
}

export function textBounds(layout: LayoutAudit | undefined, cover: boolean): QaCheckItem {
  const id = cover ? 'cover_safe_zone' : 'reels_safe_zone';
  const label = cover ? 'متن کاور در برش ۳:۴' : 'محدودهٔ امن و تداخل زیرنویس';
  if (!layout?.frames) return { id, label, status: 'warn', details: 'دادهٔ چیدمان موجود نیست. برای اندازه‌گیری، دوباره رندر کنید.' };
  const issues: string[] = [];
  if (layout.outsideMs !== undefined) issues.push('متن خارج از محدوده' + (cover ? '' : ' در ' + seconds(layout.outsideMs)));
  if (layout.captionOutsideMs !== undefined) issues.push('زیرنویس خارج از محدوده در ' + seconds(layout.captionOutsideMs));
  if (layout.collisionMs !== undefined) issues.push('هم‌پوشانی متن و زیرنویس در ' + seconds(layout.collisionMs));
  return { id, label, status: issues.length ? 'warn' : 'pass',
    details: issues.join(' · ') || 'متن‌های رندرشده در محدودهٔ راهنما هستند.' };
}

export function subtitleChecks(words: CaptionWord[], durationMs?: number): QaCheckItem[] {
  const timing = words.findIndex((w, i) => !w.text.trim() || w.startMs >= w.endMs ||
    (i > 0 && w.startMs < words[i - 1].endMs - 1) ||
    (durationMs !== undefined && w.endMs > durationMs + 100));
  const groups = captionGroups(words);
  const hard = groups.filter(group => {
    const ms = group[group.length - 1].endMs - group[0].startMs;
    const length = group.map(w => w.text).join(' ').replace(/\u200c/g, '').length;
    return ms < 300 || length > 35 || length * 1000 > ms * 22;
  });
  return [
    { id: 'subtitle_timing', label: 'زمان‌بندی زیرنویس', status: timing >= 0 ? 'fail' : 'pass',
      details: timing < 0 ? `${words.length} واژه بررسی شد.` :
        `واژهٔ ${timing+1} در ${seconds(words[timing].startMs)} خالی، خارج از ویدیو یا دارای زمان نامعتبر یا هم‌پوشان است.` },
    { id: 'subtitle_readability', label: 'فرصت خواندن زیرنویس', status: hard.length ? 'warn' : 'pass',
      details: hard.length ? `${hard.length} گروه فشرده یا سریع؛ اولین مورد در ${seconds(hard[0][0].startMs)}. زمان نمایش یا طول متن را بازبینی کنید.`
        : 'طول و سرعت نمایش گروه‌های زیرنویس در محدودهٔ پیشنهادی است.' },
  ];
}
