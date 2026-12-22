import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Exclude attached cover art and still-image demuxers masquerading as video.
export async function inspectMedia(file: string, mime: string, expected: 'image' | 'video') {
  if (!mime.startsWith(expected + '/')) throw new Error('Unexpected media extension');
  const { stdout } = await run('ffprobe', [
    '-v', 'error', '-select_streams', 'V:0',
    '-show_entries', 'stream=codec_name,width,height:format=format_name,duration',
    '-of', 'json', file,
  ], { timeout: 20_000, windowsHide: true });
  const { streams, format } = JSON.parse(stdout);
  const stream = streams?.[0];
  if (!stream?.width || !stream.height) throw new Error('Missing visual stream');
  const formats = String(format?.format_name).split(',');
  if (expected === 'image') {
    const codec = mime === 'image/jpeg' ? 'mjpeg' : mime.slice(6);
    if (stream.codec_name !== codec || !formats.some(f => f.endsWith('_pipe') || f === 'image2')) {
      throw new Error('Invalid image');
    }
    return null;
  }
  const seconds = Number(format?.duration);
  const container = mime === 'video/webm' ? 'webm' : 'mov';
  if (!formats.includes(container) || !Number.isFinite(seconds) || seconds <= 0) {
    throw new Error('Invalid video container or duration');
  }
  return Math.round(seconds * 1000);
}
