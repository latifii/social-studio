import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import * as ort from 'onnxruntime-web/wasm';

const run = promisify(execFile);
const size = 640;
const width = 360;
const frameBytes = width * size * 3;
let session: Promise<ort.InferenceSession> | undefined;

async function createDetector() {
  ort.env.wasm.numThreads = 1;
  const model = await readFile(new URL('../../models/yunet/face_detection_yunet_2023mar.onnx', import.meta.url));
  return ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
}

// YuNet expects BGR planes. Pad the center-cropped reel without stretching faces.
async function detect(frame: Buffer) {
  const net = await (session ??= createDetector());
  const plane = size * size;
  const data = new Float32Array(plane * 3);
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < width; x++) {
      const j = y * size + x + (size - width) / 2;
      data[j] = frame[i++];
      data[j + plane] = frame[i++];
      data[j + 2 * plane] = frame[i++];
    }
  }
  const outputs = await net.run({ input: new ort.Tensor('float32', data, [1, 3, size, size]) });
  const bands: { top: number; bottom: number }[] = [];
  for (const stride of [8, 16, 32]) {
    const cls = outputs['cls_' + stride].data as Float32Array;
    const obj = outputs['obj_' + stride].data as Float32Array;
    const boxes = outputs['bbox_' + stride].data as Float32Array;
    for (let i = 0; i < cls.length; i++) {
      if (Math.sqrt(Math.max(0, cls[i] * obj[i])) < 0.55) continue;
      const cy = (Math.floor(i / (size / stride)) + boxes[4*i + 1]) * stride;
      const h = Math.exp(boxes[4*i + 3]) * stride;
      bands.push({ top: Math.max(0, Math.floor(3 * (cy - h/2))),
        bottom: Math.min(1920, Math.ceil(3 * (cy + h/2))) });
    }
  }
  return bands;
}

export async function scanFaces(file: string, durationMs: number | null) {
  const count = durationMs ? Math.min(32, Math.max(2, Math.ceil(durationMs / 300))) : 1;
  const rate = durationMs ? 'fps=' + (count * 1000 / durationMs) + ':start_time=0,' : '';
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', file, '-an',
    '-vf', rate + 'scale=360:640:force_original_aspect_ratio=increase,crop=360:640',
    '-frames:v', String(count), '-pix_fmt', 'bgr24', '-f', 'rawvideo', 'pipe:1'],
    { encoding: 'buffer', windowsHide: true, timeout: 30000, maxBuffer: frameBytes * (count + 1) });
  if (!stdout.length || stdout.length % frameBytes) throw new Error('No complete frame for face detection');
  const bands = [];
  for (let i = 0; i < stdout.length; i += frameBytes) {
    bands.push(...await detect(stdout.subarray(i, i + frameBytes)));
  }
  // Merge overlapping detections, including multiple faces at the same height.
  const merged: typeof bands = [];
  for (const band of bands.sort((a,b) => a.top - b.top)) {
    const prev = merged.at(-1);
    if (prev && band.top <= prev.bottom) prev.bottom = Math.max(prev.bottom, band.bottom);
    else merged.push(band);
  }
  return merged;
}
