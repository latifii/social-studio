import fs from 'node:fs';
import path from 'node:path';

const SR = 48000;
const outDir = 'remotion/public/sfx';
fs.mkdirSync(outDir, { recursive: true });

function writeWav(filename, samples) {
  const numSamples = samples.length;
  const buffer = Buffer.alloc(44 + numSamples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(SR, 24);
  buffer.writeUInt32LE(SR * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);

  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  fs.writeFileSync(path.join(outDir, filename), buffer);
}

// 1. Soft UI Pop (tag entrance)
{
  const dur = 0.14;
  const n = Math.floor(SR * dur);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const freq = 320 + 480 * Math.exp(-t * 34);
    phase += (2 * Math.PI * freq) / SR;
    const env = Math.sin(Math.min(1, t / 0.008) * (Math.PI / 2)) * Math.exp(-t * 28);
    out[i] = Math.sin(phase) * env * 0.72;
  }
  writeWav('pop.wav', out);
}

// 2. Crisp Mouse Click + Emerald Ping (Scene 3 cursor click)
{
  const dur = 0.24;
  const n = Math.floor(SR * dur);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const clickBurst = t < 0.012 ? (Math.random() * 2 - 1) * Math.exp(-t * 240) * 0.65 : 0;
    const ping = Math.sin(2 * Math.PI * 1180 * t) * Math.exp(-t * 22) * 0.42;
    const harm = Math.sin(2 * Math.PI * 1770 * t) * Math.exp(-t * 28) * 0.22;
    out[i] = clickBurst + ping + harm;
  }
  writeWav('click.wav', out);
}

// 3. Smooth Air Whoosh (Scene 4 hook drop & transitions)
{
  const dur = 0.42;
  const n = Math.floor(SR * dur);
  const out = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const p = t / dur;
    const env = Math.sin(p * Math.PI) ** 1.6;
    const cutoff = 0.03 + 0.18 * Math.sin(p * Math.PI);
    const noise = Math.random() * 2 - 1;
    lp += cutoff * (noise - lp);
    const body = Math.sin(2 * Math.PI * (140 + 180 * (1 - p)) * t) * 0.18;
    out[i] = (lp * 1.4 + body) * env * 0.75;
  }
  writeWav('whoosh.wav', out);
}

// 4. Punchy Editorial Stamp Thud (Scene 6 "طعمه!" stamp slam)
{
  const dur = 0.36;
  const n = Math.floor(SR * dur);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const freq = 52 + 125 * Math.exp(-t * 28);
    phase += (2 * Math.PI * freq) / SR;
    const sub = Math.sin(phase) * Math.exp(-t * 11) * 0.88;
    const snap = t < 0.02 ? (Math.random() * 2 - 1) * Math.exp(-t * 140) * 0.45 : 0;
    out[i] = Math.tanh((sub + snap) * 1.35) * 0.85;
  }
  writeWav('thud.wav', out);
}

// 5. Crisp Metallic Scissors Slice (Scene 9 red slash)
{
  const dur = 0.32;
  const n = Math.floor(SR * dur);
  const out = new Float32Array(n);
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const p = t / dur;
    const noise = Math.random() * 2 - 1;
    hp = 0.82 * (hp + noise - prev);
    prev = noise;
    const env = Math.sin(p * Math.PI) * Math.exp(-t * 5);
    const ring =
      (Math.sin(2 * Math.PI * 3400 * t) * 0.25 + Math.sin(2 * Math.PI * 5100 * t) * 0.15) *
      Math.exp(-t * 18);
    out[i] = (hp * 0.55 + ring) * env * 0.9;
  }
  writeWav('snip.wav', out);
}

// 6. Warm Editorial Chime (Scene 10 check & Scene 11 CTA)
{
  const dur = 0.55;
  const n = Math.floor(SR * dur);
  const out = new Float32Array(n);
  const notes = [523.25, 659.25, 783.99]; // C5-E5-G5 warm major triad
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let sum = 0;
    notes.forEach((freq, idx) => {
      const nt = t - idx * 0.045;
      if (nt > 0) {
        const env = Math.sin(Math.min(1, nt / 0.01) * (Math.PI / 2)) * Math.exp(-nt * 6.5);
        sum += Math.sin(2 * Math.PI * freq * nt) * env * 0.32;
      }
    });
    out[i] = sum;
  }
  writeWav('chime.wav', out);
}

console.log('Generated 6 SFX files in', outDir);
