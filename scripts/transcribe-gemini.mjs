import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

const audioPath = getArg('--audio', '');
const scriptPath = getArg('--script', '');
const outPath = getArg('--out', 'episodes/01-decoy-effect/audio/timestamps.json');

if (!audioPath || !fs.existsSync(audioPath)) {
  console.error('Missing --audio <path>');
  process.exit(1);
}

const keyPath = path.join(os.homedir(), '.flow-mcp', 'gemini-key');
const apiKey = fs.readFileSync(keyPath, 'utf8').trim();

const durationSeconds = Number(
  execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', audioPath],
    { encoding: 'utf8' }
  ).trim()
);

const audioB64 = fs.readFileSync(audioPath).toString('base64');
const ext = path.extname(audioPath).toLowerCase();
const mimeType = ext === '.m4a' ? 'audio/mp4' : ext === '.mp3' ? 'audio/mpeg' : 'audio/wav';
const scriptText = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8').trim() : '';

const prompt = `Listen carefully to this Persian narration audio (total duration: ${durationSeconds.toFixed(2)} seconds).
Return ONLY valid JSON (no markdown fences) with this exact structure:
{
  "durationSeconds": ${durationSeconds.toFixed(2)},
  "segments": [
    { "id": 1, "start": 0.0, "end": 3.2, "text": "..." }
  ]
}
Break the narration into 11 tight, natural visual-beat segments (each 2.0 to 4.5 seconds long) covering the ENTIRE audio from 0.00 to ${durationSeconds.toFixed(2)} with exact spoken timestamps matching when each phrase is actually heard in the audio.
Reference Persian script:
${scriptText}`;

const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${apiKey}`;
const res = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    contents: [
      {
        parts: [
          { inlineData: { mimeType, data: audioB64 } },
          { text: prompt },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
    },
  }),
});

const data = await res.json();
if (!res.ok) {
  console.error('API Error:', JSON.stringify(data.error || data, null, 2));
  process.exit(1);
}

const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
const parsed = JSON.parse(rawText);
parsed.durationSeconds = Number(durationSeconds.toFixed(2));

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(parsed, null, 2), 'utf8');
console.log(JSON.stringify(parsed, null, 2));
