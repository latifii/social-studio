import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

const model = getArg('--model', 'gemini-3.8-flash-tts');
const voice = getArg('--voice', 'Bodi');
const tempo = Number(getArg('--tempo', '1.12'));
const style = getArg(
  '--style',
  'Speak at a natural, confident, well-paced conversational rhythm in Persian — engaging, warm, and clear, neither rushed nor slow, with natural short pauses between sentences:'
);
const textFile = getArg('--text-file', '');
const outPath = getArg('--out', 'episodes/01-decoy-effect/audio/narration.wav');

if (!textFile || !fs.existsSync(textFile)) {
  console.error('Missing --text-file <path>');
  process.exit(1);
}

const keyPath = path.join(os.homedir(), '.flow-mcp', 'gemini-key');
const apiKey = fs.readFileSync(keyPath, 'utf8').trim();
const text = fs.readFileSync(textFile, 'utf8').trim();

const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

const body = {
  contents: [
    {
      parts: [{ text: `${style}\n\n${text}` }],
    },
  ],
  generationConfig: {
    responseModalities: ['AUDIO'],
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: voice,
        },
      },
    },
  },
};

const res = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const data = await res.json();
if (!res.ok) {
  console.error(`API Error (${res.status}):`, JSON.stringify(data.error || data, null, 2));
  process.exit(1);
}

const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
if (!part) {
  console.error('No audio inlineData returned:', JSON.stringify(data, null, 2));
  process.exit(1);
}

const mimeType = part.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000';
const audioBuf = Buffer.from(part.inlineData.data, 'base64');

fs.mkdirSync(path.dirname(outPath), { recursive: true });

if (mimeType.includes('L16') || mimeType.includes('pcm')) {
  const rateMatch = mimeType.match(/rate=(\d+)/);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  const rawPath = outPath.replace(/\.\w+$/, '.pcm');
  fs.writeFileSync(rawPath, audioBuf);
  execFileSync(
    'ffmpeg',
    ['-y', '-f', 's16le', '-ar', String(sampleRate), '-ac', '1', '-i', rawPath, outPath],
    { stdio: 'pipe' }
  );
  fs.unlinkSync(rawPath);
} else {
  fs.writeFileSync(outPath, audioBuf);
}

const m4aPath = outPath.replace(/\.\w+$/, '.m4a');
if (m4aPath !== outPath) {
  const ffArgs = ['-y', '-i', outPath];
  if (tempo && tempo !== 1) {
    ffArgs.push('-filter:a', `atempo=${tempo}`);
  }
  ffArgs.push('-c:a', 'aac', '-b:a', '192k', m4aPath);
  execFileSync('ffmpeg', ffArgs, { stdio: 'pipe' });
}

const probe = execFileSync(
  'ffprobe',
  ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', m4aPath],
  { encoding: 'utf8' }
).trim();

console.log(JSON.stringify({ model, voice, tempo, mimeType, outPath, m4aPath, durationSeconds: Number(probe) }, null, 2));
