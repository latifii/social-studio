import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

const model = getArg('--model', 'lyria-3.5');
const prompt = getArg(
  '--prompt',
  'Warm, quirky, minimalist instrumental background music for a clay stop-motion psychology explainer video. Soft marimba plucks, gentle upright bass pizzicato, subtle lo-fi percussion groove, curious and clever mood, clean mix with space for a narrator voiceover, strictly instrumental, no vocals, no lyrics.'
);
const outPath = getArg('--out', 'remotion/public/music/ep01-bgm.m4a');

const keyPath = path.join(os.homedir(), '.flow-mcp', 'gemini-key');
const apiKey = fs.readFileSync(keyPath, 'utf8').trim();

const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

const res = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
    },
  }),
});

const data = await res.json();
if (!res.ok) {
  console.error(`Lyria API Error (${res.status}):`, JSON.stringify(data.error || data, null, 2));
  process.exit(1);
}

const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
if (!part) {
  console.error('No audio returned:', JSON.stringify(data, null, 2));
  process.exit(1);
}

const mimeType = part.inlineData.mimeType || 'audio/mp3';
const buf = Buffer.from(part.inlineData.data, 'base64');
fs.mkdirSync(path.dirname(outPath), { recursive: true });

const ext = mimeType.includes('wav') ? '.wav' : mimeType.includes('mpeg') || mimeType.includes('mp3') ? '.mp3' : '.bin';
const tmpRaw = outPath.replace(/\.\w+$/, `_raw${ext}`);
fs.writeFileSync(tmpRaw, buf);

execFileSync('ffmpeg', ['-y', '-i', tmpRaw, '-c:a', 'aac', '-b:a', '192k', outPath], { stdio: 'pipe' });
fs.unlinkSync(tmpRaw);

const duration = Number(
  execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outPath],
    { encoding: 'utf8' }
  ).trim()
);

console.log(JSON.stringify({ model, mimeType, outPath, durationSeconds: Number(duration.toFixed(2)) }, null, 2));
