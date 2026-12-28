import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  alignTranscriptToScript,
  LocalDiskStorageAdapter,
  normalizePersianForTts,
} from '../index.js';

describe('@studio/providers', () => {
  it('enforces ASCII keys and rejects path traversal in LocalDiskStorageAdapter', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-storage-'));
    try {
      const storage = new LocalDiskStorageAdapter(tmpRoot);
      const meta = await storage.putBuffer('brands/bugezehn/test.txt', Buffer.from('hello'));
      expect(meta.sizeBytes).toBe(5);
      expect(storage.exists('brands/bugezehn/test.txt')).toBe(true);

      await expect(storage.putBuffer('../escape.txt', Buffer.from('x'))).rejects.toThrow();
      await expect(storage.putBuffer('brands/باگ/test.txt', Buffer.from('x'))).rejects.toThrow();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('normalizes Persian text, digits, half-spaces, and pronunciation dictionary', () => {
    const out = normalizePersianForTts('اثر Decoy باعث میشه ۱۰۰ تومن یا 25% بیشتر بدی و می خری', {
      Decoy: 'دیکوی',
    });
    expect(out).toContain('دیکوی');
    expect(out).toContain('صد تومن');
    expect(out).toContain('بیست و پنج درصد');
    expect(out).toContain('می\u200Cخری');
  });

  it('aligns transcript timestamps onto canonical script words without leaking typos', () => {
    const words = alignTranscriptToScript(
      [
        { id: 's01', text: 'سلام دنیا', emphasis: ['دنیا'] },
        { id: 's02', text: 'خداحافظ همه' },
      ],
      [
        { id: 1, startSec: 0.73, endSec: 1.5, text: 'صلآم دنیآ', words: [{start: 0.73, end: 0.95}, {start: 1.24, end: 1.5}] },
        { id: 2, startSec: 1.5, endSec: 3.0, text: 'خداحافظ همه', words: [{start: 1.5, end: 2.26}, {start: 2.3, end: 3}] },
      ],
      3000
    );

    expect(words.map((w) => w.text)).toEqual(['سلام', 'دنیا', 'خداحافظ', 'همه']);
    expect(words[1].emphasis).toBe(true);
    expect(words[0].startMs).toBe(730);
    expect(words[1].startMs).toBe(1240);
    expect(() => alignTranscriptToScript([{ id: 's1', text: 'سلام' }], [], 3000)).toThrow();
    expect(words[2].startMs).toBe(1500);
    expect(words[3].endMs).toBe(3000);
  });

  it('rejects missing, overlapping and out-of-bounds speech instead of estimating from text length', () => {
    const script = [{ id: 's1', text: 'دو کلمه' }];
    const segment = { id: 1, startSec: 0, endSec: 2, text: script[0].text };
    const first = { start: 0.1, end: 0.8 };
    for (const words of [undefined, [], [first], [first, { start: 0.7, end: 1.1 }],
      [first, { start: 1, end: 2.4 }]]) {
      expect(() => alignTranscriptToScript(script, [{ ...segment, words }], 2000)).toThrow();
    }
  });
});
