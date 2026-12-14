# سند جامع فاز ۴ (Freeze): تولید هوشمند سناریو، دکوپاژ، استودیوی صدا و اتوماسیون کامل دو-دروازه‌ای

> **وضعیت سند:** نهایی و آمادهٔ شروع پیاده‌سازی در چت جدید (`نسخه ۱ — Freeze`)
> **پیش‌نیاز:** فازهای ۰، ۱، ۲ و ۳ مطابق `ARCHITECTURE_SPEC.md` کامل پیاده‌سازی شده و همهٔ بررسی‌ها (`pnpm.cmd typecheck`، `pnpm.cmd web:build` و `pnpm.cmd test` — ۷ فایل / ۱۲ تست) پاس شده‌اند.
> **هدف فاز ۴:** تبدیل استودیو به یک خط تولید کاملاً خودکار **دو-دروازه‌ای** از ایده یا متن تا خروجی نهایی آمادهٔ آپلود (`final.mp4` + `cover.png` + `caption.txt` + `export-bundle.zip`)، **بدون نیاز به چت کردن در محیط هارنس هنگام ساخت هر ریلز**.

---

## ۱. یادداشت‌های محیطی حیاتی برای چت جدید

- **سیستم‌عامل و شِل:** Windows + PowerShell 5.1. اجرای اسکریپت‌های `.ps1` مسدود است؛ **همیشه از `pnpm.cmd`** استفاده شود (نه `pnpm` خالی).
- **چسباندن دستورها:** در PowerShell 5.1 از `&&` و `||` استفاده نکن؛ از `;` و بررسی `$LASTEXITCODE` استفاده کن.
- **پشتهٔ ثابت‌شده:** Node `v22.24.0`، `Express 5`، `SQLite (better-sqlite3)` + `Drizzle ORM`، `Zod`، `React 19` + `Vite 6` + `Tailwind CSS v4`، پکیج‌های Remotion قفل‌شده روی **`4.0.242`** (`@remotion/player`، `@remotion/renderer`، `@remotion/bundler`، `@remotion/fonts`).
- **کلید Gemini:** از `process.env.GEMINI_API_KEY` یا fallback موجود در `~/.flow-mcp/gemini-key` خوانده می‌شود (`resolveGeminiApiKey`).

---

## ۲. وضعیت فعلی کدبیس پس از فاز ۳ (Inventory)

| بخش | فایل‌های کلیدی موجود |
| :--- | :--- |
| **`packages/schema`** | `src/hash.ts`, `src/brand.ts`, `src/script.ts`, `src/shot.ts`, `src/render-props.ts`, `src/publish.ts` |
| **`packages/providers`** | `src/storage.ts`, `src/persian-normalizer.ts`, `src/tts.ts` (`GeminiTtsProvider`, `normalizeAudioFile`), `src/transcribe.ts` (`GeminiTranscribeProvider`, `alignTranscriptToScript`), `src/media.ts`, `src/flow-mcp.ts` (`FlowMcpClientMediaProvider` آمادهٔ مسیر A) |
| **`presets/`** | `fa-edu-explainer.json`, `fa-dark-editorial.json`, `fa-magazine-culture.json`, `fa-bold-listicle.json` |
| **`remotion/`** | ۴ قالب کاور (`paper-torn`, `dark-editorial`, `magazine-frame`, `bold-poster`) + ۲ فرمت ویدیو (`ExplainerReel`, `ListicleReel`) + فونت‌های محلی در `remotion/public/fonts/` |
| **`studio/server`** | Express app (`src/app.ts`), `src/security.ts`, `src/events.ts` (`StudioEventBus`), `src/db/schema.ts`, `src/repositories/`, `src/queue/job-queue.ts`, `src/media/media-gate.ts`, `src/services/{qa,package,zip}.ts`, `src/render/` (worker ایزوله با IPC) |
| **`studio/mcp`** | سرور MCP محلی `stdio` → پروکسی HTTP (`src/server.ts`, `src/http-client.ts`) |
| **`studio/web`** | `src/App.tsx`, `src/api/client.ts`, `src/components/FlowStatusBar.tsx`, `src/pages/{BrandsPage,CoverStudioPage,EpisodeWorkspacePage,CostsReportPage}.tsx` |

---

## ۳. تصمیمات قطعی فاز ۴ (Locked Decisions)

1. **موتور تولید مدیا — اتصال مستقیم سرور به `flow-mcp` (بدون API مستقیم ویدیو):**
   - اتصال به APIهای مستقیم پولی ویدیو (مثل Veo/Higgsfield API) در **اولویت آخر** است و در فاز ۴ اضافه نمی‌شود.
   - برای اینکه پنل وب **بدون نیاز به چت کردن در محیط هارنس** کل ریلز را بسازد، **سرور استودیو (`studio/server`) مستقیماً به‌عنوان کلاینت MCP به `flow-mcp` وصل می‌شود (مسیر A)**؛ اپراتور مرورگر Chrome متصل به `flow-mcp` را باز کرده و دستی به Google Flow وارد می‌شود، و سرور از طریق `FlowMcpClientMediaProvider` فرمان تولید/انتظار/دانلود را اجرا می‌کند.
   - *(مسیر B / `register_media` روی Studio MCP همچنان برای سازگاری حفظ می‌شود اگر `FLOW_MCP_COMMAND` تنظیم نشده باشد).*
   - **قانون امنیتی:** هیچ مکانیزمی برای دور زدن لاگین یا کپچا ساخته نمی‌شود؛ ورود به اکانت گوگل و تعویض اکانت هنگام اتمام کردیت صرفاً به‌صورت دستی در پنجرهٔ مرئی کروم انجام می‌شود.

2. **معماری دو-دروازه‌ای (Two-Gate End-to-End Automated Pipeline):**
   - **مرحلهٔ ۱ (تولید یا ورود سناریو و دکوپاژ + کاور):** ۲ حالت شروع: (الف) ایده + منابع عکس/متن با AI، یا (ب) ورود سناریو/نریشن دستی. اصلاح دستی یا با دستور به AI ← **دروازهٔ ۱: «تأیید سناریو و دکوپاژ» (`scriptApproved = true`)**.
   - **مرحلهٔ ۲ (استودیوی صدا در سطح هر قسمت):** انتخاب «تولید AI» یا «آپلود ضبط انسانی»، تنظیم لحظه‌ای گوینده (`voice`)، سرعت (`tempo`) و لحن (`tonePreset` + `stylePrompt`)، گوش دادن به خروجی، و بازتولید نامحدود. ویرایش جزئی متن نریشن بدون تغییر تعداد بخش‌ها مجاز است (افزودن/حذف `segment` هشدار می‌دهد و کاربر را به دروازهٔ ۱ برمی‌گرداند) ← **دروازهٔ ۲: «تأیید صدا و شروع ساخت خودکار» (`audioApproved = true`)**.
   - **مرحلهٔ ۳ (اتوماسیون ۱۰۰٪ خودکار پس از دروازهٔ ۲):** بلافاصله و بدون دخالت کاربر:
     `تطبیق تایم‌کد (Gemini)` ← `قفل شدن مدت دقیق هر سکانس و ساخت Shot[] نهایی + شات عکس خام کاور` ← `تولید شات‌ها و کاور خام در Flow (سریال)` ← `رندر کاور (PNG)` ← `رندر ویدیو (MP4)` ← `کنترل کیفیت QA (FFmpeg)` ← `ساخت بستهٔ export-bundle.zip`.
   - **بازتولید تکی شات («بازتولید این شات»):** اگر بعد از پایان کار فقط یک شات مطلوب نبود، بدون سوزاندن کردیت سایر شات‌ها (به کمک کش `input_hash`) فقط همان شات بازتولید و ویدیو + بسته دوباره ساخته می‌شود.

3. **ساخت خودکار تصویر خام کاور:**
   - AI در مرحلهٔ ۱ علاوه بر سناریو و دکوپاژ، **`coverSuggestion`** (تیتر ۲خطی، کلمات رنگی، نشان، برچسب قسمت و پرامپت انگلیسی تصویر خام بدون متن) را پیشنهاد می‌دهد و کاربر در دروازهٔ ۱ می‌تواند آن را ویرایش کند؛ سپس در مرحلهٔ ۳ تصویر خام کاور هم خودکار با `flow-mcp` (`type: "image"`) ساخته و `cover.png` رندر می‌شود.

4. **منابع ورودی Brief — فقط متن و عکس (بدون آپلود ویدیو):**
   - بخش آپلود ویدیوی مرجع وجود ندارد. منابع ورودی در حالت AI فقط شامل **متن/یادداشت تایپ‌شده**، فایل‌های متنی (`.txt`, `.md`) و **حداکثر ۶ تصویر مرجع** (`.png`, `.jpg`, `.jpeg`, `.webp`) است. هر آپلود با پسوند/MIME ویدیویی صریحاً با `400` رد می‌شود.

```mermaid
flowchart TD
    Start["شروع قسمت جدید"] --> Mode{"حالت ورود؟"}
    Mode -->|"پیشنهاد با AI"| Brief["عنوان + توضیح + منابع متن/عکس + ترکیب بصری"]
    Mode -->|"سناریو/نریشن دستی"| Manual["متن نریشن دستی + ترکیب بصری"]
    Brief --> GenAI["Gemini: سناریو + دکوپاژ کامل + پرامپت Flow + پیشنهاد کاور"]
    Manual --> GenDecoupage["Gemini یا دستی: دکوپاژ سکانس‌ها روی متن خود کاربر"]
    GenAI --> Review1["ویرایش دستی یا دستور اصلاحی به AI"]
    GenDecoupage --> Review1
    Review1 -->|"دروازه ۱: تأیید سناریو"| Gate1["scriptApproved = true"]

    Gate1 --> VoiceUI["استودیوی صدا: انتخاب AI یا ضبط انسانی + سرعت/گوینده/لحن"]
    VoiceUI --> PlayVoice["تولید صدا (-14 LUFS) و گوش دادن"]
    PlayVoice -->|"تغییر لحن/سرعت/نریشن"| VoiceUI
    PlayVoice -->|"دروازه ۲: تأیید صدا و ساخت نهایی"| Gate2["audioApproved = true"]

    Gate2 --> Align["۱. تطبیق تایم‌کد Gemini + قفل مدت دقیق شات‌ها"]
    Align --> MediaGen["۲. ساخت شات‌های ویدیو/عکس + عکس خام کاور با flow-mcp"]
    MediaGen -->|"اتمام کردیت یا نیاز به ورود"| Pause["توقف صف + تعویض دستی اکانت در Chrome + دکمه ادامه"]
    Pause --> MediaGen
    MediaGen --> RenderCover["۳. رندر cover.png"]
    RenderCover --> RenderVideo["۴. رندر final.mp4 (ExplainerReel / ListicleReel)"]
    RenderVideo --> QA["۵. QA خودکار FFmpeg"]
    QA --> Zip["۶. ساخت export-bundle.zip"]
```

---

## ۴. مدل داده و اسکیماها (Data Model & `@studio/schema`)

### ۴.۱ تغییر دیتابیس SQLite (`studio/server/src/db/schema.ts` + Migration)
افزودن ۶ ستون جدید به جدول `episodes` (و تولید فایل مایگریشن جدید با `pnpm.cmd --filter @studio/server exec drizzle-kit generate`):

| ستون جدید (Drizzle / SQLite) | نوع | توضیح |
| :--- | :--- | :--- |
| `briefJson` (`brief_json`) | `text` (nullable) | JSON معتبرشده با `EpisodeBriefSchema` |
| `visualMixJson` (`visual_mix_json`) | `text` (nullable) | JSON معتبرشده با `VisualMixSchema` |
| `audioConfigJson` (`audio_config_json`) | `text` (nullable) | JSON معتبرشده با `EpisodeAudioConfigSchema` |
| `audioApproved` (`audio_approved`) | `integer` boolean, default `false` | دروازهٔ ۲: تأیید فایل صوتی توسط انسان |
| `audioApprovedAt` (`audio_approved_at`) | `integer` (`timestamp_ms`) | زمان تأیید صدا |
| `pipelineStateJson` (`pipeline_state_json`) | `text` (nullable) | وضعیت خط تولید خودکار (`PipelineStateSchema`) |

**قواعد ریست دروازه‌ها:**
- تغییر `script` (تغییر تعداد/ساختار بخش‌ها یا `saveScript`): `scriptApproved = false` و `audioApproved = false`.
- ویرایش جزئی متن نریشن در مرحلهٔ صدا (بدون تغییر تعداد `segments`): فقط `audioApproved = false` و `audio`/`timestamps` `stale` می‌شوند (دکوپاژ دست‌نخورده می‌ماند).
- تغییر `audioConfig` یا اجرای مجدد `tts` یا آپلود فایل صوتی جدید: `audioApproved = false`.

### ۴.۲ اسکیماهای جدید در `packages/schema/src/`

```ts
// packages/schema/src/episode-flow.ts

export const VisualMixPresetSchema = z.enum([
  'video-only',
  'video-image-motion',
  'image-motion',
  'video-motion',
  'image-only',
  'custom',
]);

export const VisualMixSchema = z
  .object({
    preset: VisualMixPresetSchema.default('video-image-motion'),
    videoCount: z.number().int().min(0).max(20),
    imageCount: z.number().int().min(0).max(20),
    motionCount: z.number().int().min(0).max(20),
  })
  .refine((v) => v.videoCount + v.imageCount + v.motionCount >= 1, {
    message: 'حداقل یک صحنه (ویدیو، عکس یا موشن‌گرافیک) باید انتخاب شود.',
  });

export const EpisodeBriefSchema = z.object({
  mode: z.enum(['ai-brief', 'manual-script']).default('ai-brief'),
  topic: z.string().min(1),
  instructions: z.string().optional(),
  manualNarration: z.string().optional(),
  sourceTexts: z
    .array(
      z.object({
        title: z.string().min(1),
        content: z.string().min(1).max(30_000),
      })
    )
    .max(5)
    .default([]),
  sourceImageKeys: z.array(z.string().min(1)).max(6).default([]),
  visualMix: VisualMixSchema,
});

export const SceneDecoupageSchema = z.object({
  setting: z.string().min(1),            // فضا و لوکیشن سکانس (فارسی)
  camera: z.string().min(1),             // زاویه و حرکت دوربین (فارسی)
  action: z.string().min(1),             // رخداد بصری سکانس (فارسی)
  overlayNote: z.string().optional(),    // توضیح گرافیک/متن روی تصویر
  visualPrompt: z.string().optional(),   // پرامپت انگلیسی آمادهٔ Flow (بدون متن)
  targetDurationSec: z.number().positive().optional(),
});

export const CoverSuggestionSchema = z.object({
  template: CoverTemplateIdSchema.optional(),
  headline: z.string().min(1),
  highlightWords: z.array(z.string()).default([]),
  badgeText: z.string().optional(),
  episodeLabel: z.string().optional(),
  rawImagePrompt: z.string().min(1),     // پرامپت انگلیسی تصویر خام کاور (بدون متن)
});

export const EpisodeAudioConfigSchema = z.object({
  source: z.enum(['tts', 'human']).default('tts'),
  voice: z.string().min(1).optional(),
  tempo: z.number().min(0.75).max(1.5).optional(),
  tonePreset: z.string().optional(),     // مثل: energetic | warm | analytical | dramatic | custom
  stylePrompt: z.string().optional(),
});

export const PipelineStateSchema = z.object({
  active: z.boolean().default(false),
  stage: z
    .enum([
      'idle',
      'align',
      'media_gen',
      'render_cover',
      'render_video',
      'qa',
      'package',
      'paused_for_flow',
      'done',
      'failed',
    ])
    .default('idle'),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  lastError: z.string().optional(),
});
```

- در `packages/schema/src/script.ts`: فیلد اختیاری `decoupage: SceneDecoupageSchema.optional()` به `ScriptSceneSchema` اضافه می‌شود تا اسکریپت‌های قبلی کاملاً سازگار بمانند.
- در `ScriptValidationResult` یا تابع کمکی جدید `validateScriptAgainstVisualMix(script, visualMix)`: بررسی شود تعداد صحنه‌های `clip` برابر `videoCount`، تعداد `still` برابر `imageCount` و تعداد `kinetic-text` + `title-card` برابر `motionCount` باشد.

---

## ۵. تولید هوشمند سناریو و دکوپاژ (`packages/providers/src/script-gen.ts`)

ایجاد کلاس `GeminiScriptGenerator` با استفاده از مدل `process.env.GEMINI_SCRIPT_MODEL || 'gemini-3.8-flash'` و `responseMimeType: 'application/json'`:

1. **`generateFromBrief({ brand, brief, previousEpisodes, sourceImages })`:**
   - ورودی‌ها: پروفایل کامل برند (`identity`, `tone`, `contentRules`, `media.videoStylePrompt`, `media.coverStylePrompt`, `cover`), عناوین و هوک قسمت‌های قبلی (برای عدم تکرار موضوع), `brief.topic`, `brief.instructions`, متن‌های منبع (`sourceTexts`), تصاویر منبع (`sourceImages` به‌صورت `inlineData` چندوجهی) و `visualMix`.
   - خروجی: `{ script: Script, coverSuggestion: CoverSuggestion }`.
   - الزام پرامپت: رعایت دقیق تعداد `videoCount` (`clip`)، `imageCount` (`still`)، `motionCount` (`kinetic-text`/`title-card`)، پرهیز از `forbiddenMentions`، تولید `decoupage` فارسی کامل و `visualPrompt` انگلیسی **بدون متن** برای هر `clip`/`still`، و تولید `coverSuggestion` (تیتر ۲خطی کنجکاوی‌برانگیز + پرامپت کاور بدون متن با بالای تصویر خلوت).

2. **`decoupageFromManualNarration({ brand, brief, previousEpisodes, sourceImages })`:**
   - متن `brief.manualNarration` را به بخش‌های کوتاه (`segments`) می‌شکند **بدون تغییر دادن واژگان اصلی نریشن کاربر** و روی آن `scenes` (با تعداد دقیق `visualMix`) + `decoupage` + `coverSuggestion` + `caption` + `hashtags` می‌سازد.

3. **`reviseScript({ brand, currentScript, currentCoverSuggestion, visualMix, feedback })`:**
   - دستور اصلاحی فارسی کاربر (مثلاً «هوک تندتر شود، سکانس ۲ عکس شود و کاور تیتر کوتاه‌تری داشته باشد») را اعمال و نسخهٔ جدید `{ script, coverSuggestion }` برمی‌گرداند.

4. **تضمین کیفیت خروجی:**
   - اعتبارسنجی خروجی Gemini با `ScriptSchema` + `validateScriptAgainstBrand` + `validateScriptAgainstVisualMix`.
   - در صورت خطای اسکیما یا نقض تعداد/عبارت ممنوعه، **۱ بار تلاش ترمیمی خودکار (Repair Retry)** با ارسال متن خطا به Gemini انجام می‌شود.

---

## ۶. اتصال مستقیم سرور به `flow-mcp` (Path A + لاگین دستی مرورگر)

### ۶.۰ پیش‌نیاز ابتدای اجرای فاز ۴
- پیدا کردن دستور/فایل اجرایی `flow-mcp` روی سیستم کاربر و ثبت در `.env` (`FLOW_MCP_COMMAND` و `FLOW_MCP_ARGS`) یا تنظیمات استودیو. اگر در چت اجرا متوجه شدی `FLOW_MCP_COMMAND` در `.env` خالی است، قبل از تست واقعی با کاربر هماهنگ کن یا مسیر را بپرس (برای تست‌های خودکار از mock stdio MCP server استفاده کن).

### ۶.۱ `FlowMcpManager` در `studio/server/src/media/flow-mcp-manager.ts`
- نگهداری **یک نمونهٔ Singleton** از `FlowMcpClientMediaProvider` روی پروسهٔ سرور تا روی `~/.flow-mcp/chrome-profile` تداخل قفل ایجاد نشود (بستن تمیز در `SIGINT`/`SIGTERM` و `runtime.close()`).
- ارتقای `FlowMcpClientMediaProvider` در `packages/providers/src/flow-mcp.ts`:
  - استخراج دقیق خطاهای Flow از متن خروجی ابزار (`not signed in`, `sign in`, `login`, `insufficient credits`, `out of credits`, `0 credits`) و برگرداندن خطای تایپ‌شده (`FlowAuthOrCreditError`) تا صف مدیا دقیق تشخیص دهد کی باید متوقف شود.
  - پشتیبانی از `flow_download` وقتی خروجی در پوشهٔ پروژه یا `~/.flow-mcp/downloads/<project>` ذخیره می‌شود (برگرداندن مسیر فایل دانلودشده روی دیسک و وارد کردن آن به `StorageAdapter`).

### ۶.۲ اجرای `media_gen` در `JobQueue` (`concurrency = 1`)
- وقتی `FLOW_MCP_COMMAND` تنظیم است، `JobQueue` جاب‌های `media_gen` را **سریال (۱ هم‌زمان)** اجرا می‌کند:
  1. برای شات مربوطه `flow_generate` را با `resolvedPrompt`، `max_credits = resolveEffectiveMaxCredits(shot, brand)` (در حالت بدون سقف `1_000_000`) و `on_screen_text = false` صدا می‌زند و `external_job_id` را در `jobs` ذخیره می‌کند.
  2. با `flow_wait` منتظر اتمام کار در Flow می‌ماند و فایل را با `flow_download` می‌گیرد.
  3. فایل را از طریق `StorageAdapter` در مسیر `brands/<slug>/episodes/<epSlug>/assets/<shotKey>/...` ذخیره و در `artifacts` و `cost_ledger` ثبت می‌کند.
  4. **اگر خطای ورود یا اتمام کردیت رخ داد:** جاب به وضعیت `needs_review` می‌رود، `settings.mediaQueuePaused = true` می‌شود، `pipelineState.stage = 'paused_for_flow'` ثبت و از طریق SSE به پنل اعلام می‌شود. کاربر در پنجرهٔ Chrome اکانت بعدی را باز کرده و روی دکمهٔ **«اکانت را عوض کردم، ادامه بده»** کلیک می‌کند تا از همان شات ادامه یابد.

---

## ۷. ارکستراتور خط تولید خودکار پس از دروازهٔ ۲ (`pipeline.service.ts`)

ایجاد `studio/server/src/services/pipeline.service.ts`:

1. **شرط شروع:** فقط زمانی که `episode.scriptApproved === true` و `episode.audioApproved === true` باشد.
2. **گام‌های خودکار پشت‌سرهم:**
   - **گام ۱ (`align`):** اگر تایم‌کد فعلی `stale` یا ناموجود است، `align` را اجرا و صبر می‌کند تا تایم‌کد کلمه‌ای آماده شود.
   - **گام ۲ (قفل کردن زمان‌بندی شات‌ها):** از روی تایم‌کد واقعی کلمات، مدت دقیق هر صحنهٔ `clip` را حساب می‌کند (`clamp(Math.ceil((endMs - startMs) / 1000), 3, 15)`) و آرایهٔ نهایی `Shot[]` را از روی `scenes` (که `kind === 'clip' | 'still'`) + یک شات `image` با `shotKey: 'cover'` از روی `coverProps`/`coverSuggestion` می‌سازد.
   - **گام ۳ (`media_gen`):** از طریق `MediaGate.requestMedia` شات‌های بدون کش را صف‌گذاری و سریال اجرا می‌کند تا همهٔ اسِت‌های صحنه‌ها و تصویر خام کاور (`shotKey === 'cover'`) آماده شوند.
   - **گام ۴ (`render_cover`):** مقدار `coverProps.rawImageKey` را به فایل کاور خام تولیدشده متصل کرده و `render_cover` را اجرا می‌کند.
   - **گام ۵ (`render_video`):** `render_video` را با فرمت انتخابی (`ExplainerReel` یا `ListicleReel`) اجرا می‌کند.
   - **گام ۶ (`qa` + `package`):** `runEpisodeQa` و `buildEpisodePackage` را اجرا و `pipelineState.stage = 'done'` را ثبت می‌کند.
3. **بازتولید تکی شات (`regenerateSingleShot(episodeId, shotKey)`):**
   - جاب `media_gen` با `force: true` فقط برای همان `shotKey` ایجاد می‌کند، پس از تکمیل به کمک کش `input_hash` سایر شات‌ها دست نمی‌خورند و فقط مرحلهٔ متناظر (`render_cover` اگر `shotKey === 'cover'`، وگرنه `render_video` ← `qa` ← `package`) خودکار دوباره اجرا می‌شود.

---

## ۸. اندپوینت‌های جدید REST در `studio/server`

| متد و مسیر | عملکرد |
| :--- | :--- |
| `POST /api/episodes/:id/brief/sources` | آپلود تصویر مرجع (`.png/.jpg/.webp`) یا فایل متنی (`.txt/.md`) برای Brief. **آپلود ویدیو با `400` رد می‌شود.** |
| `PUT /api/episodes/:id/brief` | ذخیرهٔ `briefJson` و `visualMixJson`. |
| `POST /api/episodes/:id/script/generate` | فراخوانی `GeminiScriptGenerator` (حالت `ai-brief` یا `manual-script`) و ذخیرهٔ پیش‌نویس سناریو + `coverProps` پیشنهادی (بدون تأیید). |
| `POST /api/episodes/:id/script/revise` | اعمال دستور اصلاحی فارسی روی سناریو و کاور پیشنهادی با Gemini. |
| `PUT /api/episodes/:id/audio-config` | ذخیرهٔ تنظیمات صدای مخصوص همین قسمت (`source`, `voice`, `tempo`, `tonePreset`, `stylePrompt`) و ریست `audioApproved = false`. |
| `POST /api/episodes/:id/audio/approve` | **دروازهٔ ۲ (توسط انسان):** بررسی وجود فایل صوتی و تنظیم `audioApproved = true`؛ در صورت `autoBuild !== false` شروع خودکار `PipelineService`. |
| `POST /api/episodes/:id/pipeline/start` | شروع دستی/مجدد خط تولید خودکار (نیازمند هر دو تأییدیه). |
| `POST /api/episodes/:id/pipeline/resume` | ادامهٔ خط تولید پس از تعویض اکانت Flow یا ری‌استارت. |
| `POST /api/episodes/:id/pipeline/cancel` | توقف خط تولید و لغو جاب‌های در حال اجرا. |
| `POST /api/episodes/:id/shots/:shotKey/regenerate` | بازتولید فقط یک شات و رندر مجدد خروجی. |
| `POST /api/flow/check-connection` | فراخوانی `flow_status` روی `FlowMcpManager` (باز کردن/چک کردن جلسهٔ Chrome و همگام‌سازی کردیت با نوار وضعیت). |
| `GET` / `PUT /api/settings/flow-mcp` | خواندن و تنظیم دستور اجرای `flow-mcp` (`command`, `args`) در `settings` دیتابیس (بدون نمایش یا ذخیرهٔ هیچ رمز/کلید). |

---

## ۹. بازطراحی جریان کار قسمت در پنل وب (`studio/web`)

صفحهٔ `EpisodeWorkspacePage.tsx` به یک **جریان مرحله‌به‌مرحلهٔ ۴قدمی (Guided 4-Step Wizard)** تبدیل می‌شود (در عین حال امکان بازگشت به هر قدم قبلی برای ویرایش محفوظ است):

1. **قدم ۱ — ایده، منابع و ترکیب بصری:**
   - سوییچ واضح بین **«پیشنهاد سناریو با هوش مصنوعی»** و **«سناریو و نریشن خودم را دارم»**.
   - ورودی عنوان، توضیح اختیاری، کادر متن منبع + آپلود عکس/فایل متنی (فقط متن و عکس، بدون ویدیو).
   - **تنظیم‌کنندهٔ ترکیب بصری (`VisualMix`):** دکمه‌های پریست آماده (`فقط ویدیو`، `ویدیو + عکس + موشن`، `عکس + موشن`، `ویدیو + موشن`، `سفارشی`) + ۳ عدد قابل تنظیم برای **تعداد ویدیو**، **تعداد عکس** و **تعداد صفحه موشن‌گرافیک**.
   - دکمهٔ **«تولید پیشنهاد سناریو، دکوپاژ و کاور»**.

2. **قدم ۲ — بازبینی سناریو، دکوپاژ و کاور (دروازهٔ ۱):**
   - نمایش کارت به ازای هر سکانس: متن نریشن (`segments`) + **دکوپاژ کامل** (لوکیشن/فضا، زاویه دوربین، اکشن، نوع صحنه، پرامپت انگلیسی Flow).
   - نمایش و ویرایش پیشنهاد کاور (`template`، تیتر ۲خطی، کلمات رنگی، نشان، پرامپت تصویر خام کاور).
   - هم امکان **ویرایش مستقیم هر فیلد**، هم باکس **«دستور اصلاحی به AI»** (مثلاً «لحن هوک صمیمی‌تر شود و سکانس ۳ عکس شود»).
   - دکمهٔ سبز برجسته: **«تأیید سناریو و رفتن به استودیوی صدا (دروازه ۱)»**.

3. **قدم ۳ — استودیوی صدا و تست شنیداری (دروازهٔ ۲):**
   - انتخاب بین **«تولید با AI»** یا **«آپلود ضبط انسانی»**.
   - کنترل‌های مخصوص همین قسمت: انتخاب گوینده (`Bodi`, `Kore`, ... یا ورودی دلخواه)، **اسلایدر سرعت (`0.85x` تا `1.35x`)**، چیپ‌های آمادهٔ لحن (`پرانرژی و محاوره‌ای`، `جدی و تحلیلی`، `آرام و داستانی`، `سفارشی`) + کادر توضیح لحن، و ویرایشگر متن نریشن.
   - دکمهٔ **«ساخت و تست صدا»** + پخش‌کنندهٔ صوتی مستقیم (`<audio controls>`) + مقایسهٔ متن نرمال‌شده؛ می‌توانی بارها سرعت/لحن را عوض کنی و دوباره گوش بدهی تا رضایت کامل حاصل شود.
   - دکمهٔ سبز اصلی: **«صدا عالیه! تأیید و شروع ساخت خودکار ریلز (دروازه ۲)»**.

4. **قدم ۴ — خط تولید خودکار و تحویل نهایی:**
   - نوار پیشرفت زندهٔ ۶مرحله‌ای از SSE: `تایم‌کد` ← `ساخت مدیا در Flow` ← `رندر کاور` ← `رندر ویدیو` ← `کنترل کیفیت QA` ← `ساخت ZIP`.
   - در صورت توقف Flow به خاطر ورود/کردیت: بنر راهنما + دکمهٔ **«اکانت را در کروم عوض کردم، ادامه بده»**.
   - گالری شات‌های ساخته‌شده (همراه با دکمهٔ **«بازتولید این شات»** روی هر شات و شات کاور).
   - پیش‌نمایش زنده در `@remotion/player` (کاور + ویدیو)، گزارش QA، دانلود `export-bundle.zip`، کپی کپشن و فرم ثبت دستی انتشار.

- **ارتقای `FlowStatusBar.tsx`:** افزودن دکمهٔ **«بررسی اتصال / باز کردن Flow»** و مودال کوچک تنظیم مسیر `flow-mcp` (فقط اگر تنظیم نشده باشد).

---

## ۱۰. نقشهٔ راه اجرایی فاز ۴ و معیارهای پایان (Verification)

### زیرمرحله‌ها
- **۴.۰ (اتصال Flow):** تنظیم و تست `FLOW_MCP_COMMAND` در `.env` / Settings، بررسی باز شدن کروم و خروجی `flow_status`.
- **۴.۱ (اسکیما و دیتابیس):** `packages/schema/src/episode-flow.ts` + به‌روزرسانی `script.ts` + مایگریشن Drizzle (`drizzle-kit generate`).
- **۴.۲ (سرویس AI و اتصال Flow):** `GeminiScriptGenerator` در `packages/providers` + `FlowMcpManager` + اجرای کامل `media_gen` در `JobQueue`.
- **۴.۳ (ارکستراتور و اندپوینت‌ها):** `PipelineService` دو-دروازه‌ای، بازتولید تکی شات و تمام اندپوینت‌های بخش ۸.
- **۴.۴ (پنل وب ۴قدمی):** بازطراحی `EpisodeWorkspacePage.tsx` و ارتقای `FlowStatusBar.tsx` + اضافه کردن تب/لینک تنظیمات سبک `flow-mcp`.
- **۴.۵ (تست و تایید):**
  - تست‌های واحد و یکپارچه (`vitest`): اسکیماهای جدید، `GeminiScriptGenerator` (با mock HTTP)، جریان کامل دو-دروازه‌ای با **Mock Flow MCP Server** (صفر کردیت واقعی)، توقف در خطای اتمام کردیت و ادامه پس از `account-switched`، بازتولید تکی شات با کش `input_hash` سایر شات‌ها، و رد آپلود ویدیو در منابع Brief (`400`).
  - پاس شدن `pnpm.cmd typecheck`، `pnpm.cmd --filter @studio/web build` و `pnpm.cmd test`.

---

## ۱۱. پرامپت آماده برای شروع در چت جدید (Handoff Prompt)

در یک چت جدید کافی است این متن را بفرستی:

> «سند `@PHASE4_SPEC.md` و خلاصهٔ کلی `@ARCHITECTURE_SPEC.md` را بخوان و **فاز ۴** را دقیقاً طبق `@PHASE4_SPEC.md` پیاده‌سازی کن. یادت باشد در این سیستم ویندوزی از `pnpm.cmd` استفاده کنی و در تست‌ها هیچ کردیت واقعی Google Flow مصرف نشود. پیش از گام ۴.۰ اگر برای دستور اجرای `flow-mcp` روی سیستم نیاز به مسیر داشتی فقط همان یک مورد را بپرس و بقیه را طبق سند کامل پیاده و تست کن.»
