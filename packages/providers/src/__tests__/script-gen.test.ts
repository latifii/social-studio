import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { EpisodeBriefSchema, resolveBrandProfile } from '@studio/schema';
import { GeminiScriptGenerator } from '../script-gen.js';

const presetsDir = path.resolve(import.meta.dirname, '../../../../presets');
const loadPreset = (name: string) =>
  JSON.parse(fs.readFileSync(path.join(presetsDir, `${name}.json`), 'utf8'));

function makeBrand() {
  return resolveBrandProfile(
    {
      slug: 'bugezehn',
      extends: 'preset:fa-edu-explainer',
      identity: {
        name: 'باگ ذهن',
        handle: '@bugezehn',
        language: 'fa',
        niche: 'خطاهای شناختی',
      },
    },
    loadPreset
  ).resolved;
}

function makeGeminiResponse(payload: unknown) {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

describe('GeminiScriptGenerator (mocked HTTP)', () => {
  it('generates script + decoupage + coverSuggestion from brief and multimodal images', async () => {
    const brand = makeBrand();
    const brief = EpisodeBriefSchema.parse({
      mode: 'ai-brief',
      topic: 'اثر لنگر',
      instructions: 'با مثال قیمت قهوه',
      sourceTexts: [{ title: 'یادداشت', content: 'عدد اول ذهن را قفل می‌کند.' }],
      sourceImageKeys: ['brands/bugezehn/episodes/ep02/brief-sources/ref.png'],
      visualMix: { preset: 'video-image-motion', videoCount: 1, imageCount: 1, motionCount: 1 },
    });

    let capturedBody: { contents?: Array<{ parts?: unknown[] }> } = {};
    const mockFetch: typeof fetch = async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return makeGeminiResponse({
        script: {
          title: 'اثر لنگر در قیمت‌گذاری',
          hook: 'چرا قیمت خط‌خورده گولت می‌زند؟',
          segments: [
            { id: 's01', text: 'چرا قیمت خط‌خورده گولت می‌زند؟', emphasis: ['قیمت'] },
            { id: 's02', text: 'مغز به عدد اول تکیه می‌کند.' },
            { id: 's03', text: 'این تله را بشناس و بفرست برای دوستت.' },
          ],
          scenes: [
            {
              id: 'sc01',
              segmentIds: ['s01'],
              kind: 'clip',
              shotKey: 'shot-01',
              decoupage: {
                setting: 'کافه مینیاتوری گرم',
                camera: 'کلوزآپ آهسته',
                action: 'شخصیت به تابلوی قیمت نگاه می‌کند',
                visualPrompt: 'Clay character looking at cafe counter, warm studio light, no text',
              },
            },
            {
              id: 'sc02',
              segmentIds: ['s02'],
              kind: 'still',
              shotKey: 'shot-02',
              motion: 'kenburns-in',
              decoupage: {
                setting: 'میز چوبی',
                camera: 'نمای بالا',
                action: 'دو لیوان قهوه در اندازه‌های متفاوت',
                visualPrompt: 'Two clay coffee cups on wooden table, no text',
              },
            },
            {
              id: 'sc03',
              segmentIds: ['s03'],
              kind: 'kinetic-text',
              onScreenText: 'اثر لنگر',
              decoupage: {
                setting: 'پس‌زمینه کاغذی',
                camera: 'ثابت',
                action: 'نمایش تیتر اثر لنگر',
              },
            },
          ],
          cta: 'بفرست برای دوستت',
          caption: 'توضیح اثر لنگر در خرید روزمره',
          hashtags: ['#باگ_ذهن', '#روانشناسی'],
        },
        coverSuggestion: {
          template: 'paper-torn',
          headline: 'چرا تخفیف‌ها\nگولت می‌زنند؟',
          highlightWords: ['تخفیف‌ها'],
          badgeText: 'باگ ذهن #۲',
          episodeLabel: 'قسمت ۲',
          rawImagePrompt: 'Clay character holding oversized price tag, clean upper 42%, no text',
        },
      });
    };

    const gen = new GeminiScriptGenerator({ apiKey: 'test-key', fetchImpl: mockFetch });
    const res = await gen.generateFromBrief({
      brand,
      brief,
      previousEpisodes: [{ title: 'اثر تله', hook: 'چرا فنجان وسطی را انتخاب می‌کنی؟' }],
      sourceImages: [{ mimeType: 'image/png', dataBase64: 'AAAA' }],
    });

    expect(res.repaired).toBe(false);
    expect(res.script.scenes.length).toBe(3);
    expect(res.coverSuggestion.headline).toContain('تخفیف‌ها');
    expect(capturedBody.contents?.[0].parts?.length).toBe(2); // 1 inlineData + 1 text prompt
  });

  it('automatically repairs invalid visualMix / forbiddenMentions once', async () => {
    const brand = makeBrand();
    const brief = EpisodeBriefSchema.parse({
      mode: 'manual-script',
      topic: 'نریشن دستی',
      manualNarration: 'جمله اول تست است. جمله دوم ادامه دارد.',
      visualMix: { preset: 'image-motion', videoCount: 0, imageCount: 1, motionCount: 1 },
    });

    let callCount = 0;
    const mockFetch: typeof fetch = async () => {
      callCount++;
      if (callCount === 1) {
        // First response violates visualMix (returns clip instead of still) and includes forbiddenMention
        return makeGeminiResponse({
          script: {
            title: 'نریشن دستی',
            hook: 'جمله اول تست است.',
            segments: [
              { id: 's01', text: 'جمله اول تست است.' },
              { id: 's02', text: 'از نام کتاب نقل شده.' },
            ],
            scenes: [
              {
                id: 'sc01',
                segmentIds: ['s01'],
                kind: 'clip',
                shotKey: 'shot-01',
                decoupage: { setting: 'اتاق', camera: 'ثابت', action: 'حرکت', visualPrompt: 'Clay desk, no text' },
              },
              {
                id: 'sc02',
                segmentIds: ['s02'],
                kind: 'kinetic-text',
                onScreenText: 'ادامه',
              },
            ],
            cta: 'بفرست',
            caption: 'کپشن',
            hashtags: ['#تست'],
          },
          coverSuggestion: {
            headline: 'تیتر\nدوم',
            highlightWords: [],
            rawImagePrompt: 'Minimal clay scene, no text',
          },
        });
      }

      // Second (repaired) response matches visualMix and drops forbiddenMention
      return makeGeminiResponse({
        script: {
          title: 'نریشن دستی',
          hook: 'جمله اول تست است.',
          segments: [
            { id: 's01', text: 'جمله اول تست است.' },
            { id: 's02', text: 'جمله دوم ادامه دارد.' },
          ],
          scenes: [
            {
              id: 'sc01',
              segmentIds: ['s01'],
              kind: 'still',
              shotKey: 'shot-01',
              motion: 'kenburns-in',
              decoupage: { setting: 'اتاق', camera: 'ثابت', action: 'نور', visualPrompt: 'Clay desk, no text' },
            },
            {
              id: 'sc02',
              segmentIds: ['s02'],
              kind: 'kinetic-text',
              onScreenText: 'ادامه',
            },
          ],
          cta: 'بفرست',
          caption: 'کپشن تمیز',
          hashtags: ['#تست'],
        },
        coverSuggestion: {
          headline: 'تیتر\nدوم',
          highlightWords: [],
          rawImagePrompt: 'Minimal clay scene, no text',
        },
      });
    };

    const gen = new GeminiScriptGenerator({ apiKey: 'test-key', fetchImpl: mockFetch });
    const res = await gen.decoupageFromManualNarration({ brand, brief });
    expect(callCount).toBe(2);
    expect(res.repaired).toBe(true);
    expect(res.script.scenes[0].kind).toBe('still');

    // Also test reviseScript
    callCount = 0;
    const rev = await gen.reviseScript({
      brand,
      currentScript: res.script,
      currentCoverSuggestion: res.coverSuggestion,
      visualMix: brief.visualMix,
      feedback: 'هوک تندتر شود',
    });
    expect(rev.script.scenes.length).toBe(2);
  });
});
