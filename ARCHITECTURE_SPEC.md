# سند جامع محصول و معماری نهایی (نسخه ۴ — Freeze): استودیوی مولتی‌برند تولید ریلز اینستاگرام

> **وضعیت سند:** نهایی پس از بازبینی فنی نسخهٔ ۳ (آمادهٔ شروع پیاده‌سازی فاز ۱)
> **محدودهٔ محصول:** سیستم لوکال تولید و مدیریت ریلزهای عمودی (`9:16`, `1080×1920`) برای **۷ تا ۸ اکانت اینستاگرام**، **بدون اتصال مستقیم به Instagram API** (انتشار دستی)، با موتور تولید مدیا **`flow-mcp`** (یک اکانت Flow Pro فعال در هر لحظه، با تعویض دستی اکانت) و معماری آماده برای APIهای آینده (مثل **Higgsfield**).
> **کاربر:** تک‌نفره (بدون تیم).

### تغییرات نسخهٔ ۴ نسبت به نسخهٔ ۳
- حذف «حوضچهٔ هم‌زمان ۳ اکانت Flow» ← **یک اکانت فعال + تعویض دستی** پس از اتمام کردیت (ورود به اکانت گوگل در مرورگر متصل به `flow-mcp`).
- **ماکزیمم کردیت اختیاری (پیش‌فرض بدون سقف):** کاربر می‌تواند در صورت تمایل سقف کردیت وارد کند؛ اگر خالی بگذارد (`null`)، سیستم بدون سقف عمل می‌کند و `max_credits` پیش‌فرض `flow-mcp` (`25`) با عدد بالا خنثی می‌شود.
- **کوچک‌سازی فاز ۱:** پیاده‌سازی **۲ قالب کاور متضاد** (`paper-torn` و `dark-editorial`) و **۱ فرمت ویدیو** (`ExplainerReel`) در فاز ۱ و انتقال مابقی به فاز ۳.
- افزوده شدن اسکیمای کامل `Script`، `Shot`، `CoverProps` و `VideoProps` (بخش ۷.۴).
- قسمت ۱ (`01-decoy-effect`) به‌عنوان **Legacy آرشیو** می‌شود و بازسازی نمی‌شود.
- تایم‌کد با **Gemini** (`transcribe-gemini.mjs`) باقی می‌ماند (Whisper حذف شد).
- قطعی شدن پشتهٔ ابزار (Express, pnpm, tsx, vitest)، قراردادهای MCP/توکن، قیدهای دیتابیس و ستون‌های تکمیلی.

---

## ۱. ما چه محصولی می‌سازیم؟ (Product Overview)

**استودیوی مولتی‌برند تولید ریلز (Local Multi-Brand Reels Studio)** یک نرم‌افزار وب لوکال (فارسی RTL) + سرور مدیریت و رندر روی ویندوز است که با یک موتور مشترک و پروفایل‌های کاملاً داینامیک، تولید ریلز و کاور را برای **۷ تا ۸ پیج اینستاگرام با هویت‌های کاملاً متفاوت** مدیریت و خودکارسازی می‌کند.

### هدف محصول
- **ساخت برند جدید بدون کدنویسی:** اضافه کردن پیج‌های ۲ تا ۸ فقط از طریق فرم/پروفایل برند انجام شود و هم **کاور**، هم **ویدیو (زیرنویس/فرمت/موشن)**، هم **صدا (TTS)** و هم **سبک تصویرسازی** آن پیج کاملاً مستقل و یکدست باشد.
- **حذف غلط املایی فارسی در کاور و زیرنویس:** تمام تصاویر AI **بدون متن** تولید شوند و تمام تایپوگرافی کاور و زیرنویس توسط **Remotion** رندر شود.
- **ثبت شفاف مصرف با سقف اختیاری (پیش‌فرض بدون سقف):** مصرف در `cost_ledger` ثبت می‌شود (جهت گزارش). کاربر می‌تواند در صورت تمایل ماکزیمم کردیت وارد کند؛ اگر وارد نکند (`null`)، سیستم **بدون هیچ سقفی** کار می‌کند و تولید را مسدود نمی‌کند. تنها دروازه، **تأیید سناریو توسط انسان** پیش از ساخت ویدیوهای Flow است.
- **خروجی آمادهٔ آپلود دستی:** برای هر قسمت یک بستهٔ خروجی آماده (`final.mp4` + `cover.png` + `caption.txt`) تولید شود.

---

## ۲. وضعیت فعلی پروژه در ریپوزیتوری (Current Workspace Inventory)

پیش از شروع فاز ۱، این دارایی‌ها در `c:\Users\Hamed\Desktop\Project\create-social` موجودند:

- **Git:** ریپو `git init` شده است. **پیش از هر جابه‌جایی فایل** باید `.gitignore` (شامل `data/`، `node_modules/`، `.env`، `episodes/**/assets`، `episodes/**/audio`، `episodes/**/out`، `*.mp4`, `*.wav`, `*.m4a`) ساخته و یک commit اولیه زده شود.
- **قسمت اول پیج اول (`@bugezehn` — باگ ذهن):**
  - فایل‌ها در `episodes/01-decoy-effect/` (`script.md`, `audio/`, `assets/`, `out/`).
  - پیش‌نمایش گرید: `preview/ep01-grid-preview.png`.
- **پروژهٔ فعلی Remotion (`remotion/`):**
  - Remotion 4 + React 19 + TypeScript + `lucide-react` + `@remotion/google-fonts` (`Vazirmatn`, `Lalezar`).
  - کاور فعلی `@bugezehn`: `remotion/src/cover-system/` (`tokens.ts`, `TornTapeBadge.tsx`, `BugezehnCover.tsx`, `episodes.ts`).
  - ویدیوی دست‌ساز قسمت اول: `remotion/src/Ep01DecoyEffect.tsx` و `remotion/src/components/` (`CaptionsOverlay`, `DecoyMotionScenes`, `KineticText`).
- **اسکریپت‌ها و مستندات موجود:**
  - `scripts/generate-tts.mjs` (`gemini-3.8-flash-tts`, voice `Bodi`, `--tempo 1.12`)، `scripts/generate-music.mjs`، `scripts/generate-sfx.mjs`، `scripts/transcribe-gemini.mjs`.
  - `COVER_DESIGN_SYSTEM.md` و `.agents/skills/cognitive-reels/SKILL.md`.

### ۲.۱ سیاست قسمت ۱ (Legacy Archive — تصمیم قطعی)
- قسمت ۱ **بازسازی نمی‌شود**. کامپوننت‌های `Ep01DecoyEffect.tsx` و `DecoyMotionScenes.tsx` به `remotion/src/legacy/ep01/` منتقل و فقط به‌عنوان composition آرشیوی (`Legacy-Ep01`) نگه داشته می‌شوند. قانون «بدون کد مخصوص برند» شامل پوشهٔ `legacy/` نمی‌شود.
- **فایل‌های معتبر (canonical) قسمت ۱** که به Storage مهاجرت داده و در `artifacts` ثبت می‌شوند:
  - صدا: `audio/narration-final-v2.wav` (+ نسخهٔ `m4a`) · تایم‌کد: `audio/timestamps-final.json`
  - خروجی: `out/final.mp4` · کاور: `out/cover.png` · اسِت‌ها: همهٔ `assets/*`
- **سایر نسخه‌ها** (`narration.*`, `narration-v2.*`, `narration-final.*`, `narration-final-v2-43s.m4a`, `narration-opt2.txt`, `final-v2.mp4`, `final-v3-sfx.mp4`, `final-master.mp4`, `timestamps.json`) بدون ثبت در `artifacts` به `data/brands/bugezehn/episodes/01-decoy-effect/archive/` منتقل می‌شوند.
- قسمت ۱ در دیتابیس با `format_id = "legacy"` و همهٔ `episode_steps` در وضعیت `done` ثبت می‌شود و به‌عنوان نمونهٔ طلایی (`examples`) قابل استفاده است.

---

## ۳. تصمیمات قطعی و محدودهٔ قفل‌شده (Locked Decisions)

| محور | تصمیم نهایی |
| :--- | :--- |
| **تعداد اکانت‌ها** | حداکثر **۷ تا ۸ اکانت اینستاگرام** (ریتم انتشار برای هر برند کاملاً آزاد). |
| **محیط اجرا** | **کاملاً لوکال روی ویندوز**، تک‌کاربره (بدون Docker، PostgreSQL، MinIO یا Worker راه‌دور). |
| **انتشار اینستاگرام** | **بدون Instagram API**. خروجی = بستهٔ آمادهٔ آپلود دستی + ثبت دستی `published_at`، `post_url` و آمار اختیاری. |
| **دیتابیس** | **`SQLite` (`better-sqlite3`) + `Drizzle ORM`** (با شروط بخش ۵.۲). |
| **سرور** | **Node.js 22 + Express** + `zod`. |
| **مونوریپو و ابزار** | **`pnpm` workspaces**، TypeScript، اجرای مستقیم TS با **`tsx`**، تست با **`vitest`**. |
| **تولید مدیا** | دروازهٔ واحد **`MediaProvider`**: پیش‌فرض **`flow-mcp`** با **یک اکانت فعال**؛ طراحی آماده برای Adapterهای آینده (Higgsfield / Veo / Imagen API). |
| **سقف کردیت** | **اختیاری توسط کاربر** (`maxCreditsPerScene` در برند یا `maxCredits` در شات؛ پیش‌فرض `null` = بدون سقف). |
| **تایم‌کد** | **Gemini** (`scripts/transcribe-gemini.mjs`) + تطبیق ترتیبی با متن نریشن. |
| **اتصال ایجنت به سیستم** | **Studio Local MCP** (stdio) که فقط واسط HTTP به سرور است. |
| **لایسنس Remotion** | استفادهٔ فردی/تک‌نفره؛ نیازی به لایسنس شرکتی نیست. |

---

## ۴. منابع Flow و ثبت مصرف (Flow Account & Tracking)

- **منبع:** چند اکانت Google Flow Pro، اما **در هر لحظه فقط یک اکانت فعال** است. `flow-mcp` یک مرورگر Chrome باز می‌کند که در آن اکانت گوگل وارد شده است.
- **تعویض اکانت (دستی):** وقتی کردیت اکانت فعلی تمام شد، اپراتور در همان مرورگر به Google Flow با اکانت بعدی وارد می‌شود. هیچ مدیریت هم‌زمان یا Pool خودکاری لازم نیست.
- **سیاست فنی مصرف:**
  1. **سقف کردیت اختیاری (پیش‌فرض بدون سقف):** کاربر می‌تواند در تنظیمات برند (`media.maxCreditsPerScene`) یا به‌ازای هر شات (`Shot.maxCredits`) یک ماکزیمم کردیت دلخواه وارد کند. اگر وارد نکند (`null`)، حالت **بدون سقف** فعال است و هنگام فراخوانی `flow_generate` مقدار `max_credits` صریحاً روی یک عدد بسیار بزرگ (مثلاً `1000000`) گذاشته می‌شود تا سقف پیش‌فرض `flow-mcp` (`25`) صحنه‌های گران‌تر را بی‌صدا رد نکند. هیچ محدودیت سخت یا سقف تعداد کلیپ اجباری در پروفایل برند وجود ندارد.
  2. **صف سریال:** چون `flow-mcp` کارها را یکی‌یکی و با مکث انسانی اجرا می‌کند، `media_gen` همیشه **۱ هم‌زمان** است.
  3. **اتمام کردیت:** اگر `flow-mcp` خطای اتمام کردیت/نیاز به ورود برگرداند، جاب به وضعیت `needs_review` با پیام «اکانت را عوض کنید» می‌رود و صف `media_gen` متوقف (paused) می‌شود تا اپراتور اکانت را عوض کرده و «ادامه» را بزند.
  4. **برچسب اکانت:** تنظیم سراسری `activeFlowAccountLabel` (در پنل/تنظیمات سرور، مثلاً `flow-1`) هنگام تعویض دستی به‌روزرسانی می‌شود و روی هر ردیف `jobs` و `cost_ledger` ثبت می‌شود (فقط برای گزارش). خروجی `flow_status` (کردیت باقی‌مانده) در پنل نمایش داده می‌شود.
  5. تصاویر خام کاور (`9:16`, بدون متن) هم از `flow-mcp` (`type: "image"`) تولید می‌شوند.
  6. **دروازهٔ تأیید سناریو:** ساخت جاب `media_gen` فقط وقتی مجاز است که `script_approved = true` باشد (بخش ۶.۱).

### ۴.۱ مسیر فنی اتصال به `flow-mcp` (با Spike کوچک ابتدای فاز ۲)
`flow-mcp` یک MCP Server متصل به مرورگر Chrome است (کاربر در مرورگر به Google Flow وارد می‌شود و `flow-mcp` با آن جلسه کار می‌کند). دو مسیر پشتیبانی می‌شود:
- **مسیر B (جریان اصلی پیش‌بینی‌شده — مرورگر + ایجنت):** اپراتور در مرورگر لاگین می‌کند و `flow-mcp` به **ایجنت** متصل است. ابتدا `request_media` روی Studio MCP شات‌لیست را ثبت و جاب‌ها را می‌سازد، ایجنت آن‌ها را با `flow-mcp` اجرا می‌کند و فایل‌های نهایی را با ابزار `register_media` به سرور تحویل می‌دهد (سرور فایل را به Storage کپی، `sha256` را محاسبه و `artifacts`/`cost_ledger` را ثبت می‌کند).
- **مسیر A (بررسی در Spike کوچک ابتدای فاز ۲):** در ابتدای فاز ۲ یک آزمایش کوچک انجام می‌شود که آیا سرور استودیو می‌تواند مستقیم با `@modelcontextprotocol/sdk` به‌عنوان **کلاینت MCP** به `flow-mcp` وصل شود و `flow_status` / `flow_generate` / `flow_wait` / `flow_download` را مستقیم صدا بزند یا نه. تنها در صورت موفقیت کامل این Spike مسیر A فعال می‌شود؛ در غیر این صورت همان مسیر B استفاده می‌شود.
- در هر دو مسیر، **شناسهٔ جاب Flow** در `jobs.external_job_id` ذخیره می‌شود و Adapter هر دو را پشتیبانی می‌کند.

---

## ۵. معماری کلان و منبع حقیقت (Architecture & Source of Truth)

```mermaid
flowchart TD
    User["اپراتور"] --> WebUI["Local Frontend Studio<br/>(Vite + React 19 + TS + Tailwind RTL<br/>+ @remotion/player)"]
    User --> Agent["AI Agent (Antigravity)<br/>+ Dynamic Multi-Brand Skill"]

    WebUI <-->|"REST API + SSE<br/>(127.0.0.1 + Token)"| Server["Local Studio Server<br/>(Node.js 22 + Express)"]
    Agent <-->|"Studio MCP (stdio)<br/>→ HTTP proxy + Token"| Server
    Agent -.->|"مسیر B فقط"| FlowMCP

    Server <--> DB[("SQLite (better-sqlite3)<br/>Drizzle ORM + WAL")]
    Server <--> Storage["StorageAdapter (Local Disk)<br/>data/brands/slug/..."]

    Server --> RenderProc["Isolated Child Process (IPC)<br/>@remotion/renderer + FFmpeg"]
    Server --> Voice["Persian Normalizer + Gemini TTS<br/>+ Gemini Transcript + Alignment"]
    Server --> MediaGate["Single MediaProvider Gate"]
    MediaGate -->|"مسیر A"| FlowMCP["flow-mcp<br/>(Chrome, 1 active account)"]
    MediaGate --> Future["Higgsfield / Future APIs"]
```

### ۵.۱ جدول منبع حقیقت (Single Source of Truth)

**قانون مطلق:** فقط و فقط **پروسهٔ سرور استودیو** فایل `studio.db` را باز می‌کند. ایجنت، پروسهٔ MCP، پروسهٔ رندر و اسکریپت‌ها هرگز مستقیم به `studio.db` دست نمی‌زنند.

| داده | منبع حقیقت | وضعیت نسخهٔ دیگر |
| :--- | :--- | :--- |
| **پروفایل برند** | جدول `brand_versions` (پروفایل **resolve‌شده**) | `brand.md` فقط خروجی خواندنی تولیدشده توسط سرور (با سرتیتر «خودکار؛ ویرایش نکنید»). |
| **سناریو (`script`)** | دیتابیس (`episodes.script_json`) | ثبت فقط با `save_script` (اعتبارسنجی `zod`، hash، ابطال مراحل بعدی، ریست تأیید). `script.md` فقط خروجی خواندنی است. |
| **فایل‌ها و اسِت‌ها** | فایل روی `StorageAdapter` | متادیتا در `artifacts` فقط از طریق سرور. |
| **وضعیت مراحل و صف** | فقط دیتابیس (`episode_steps`, `jobs`) | — |

### ۵.۲ شروط الزامی پیکربندی SQLite (`better-sqlite3` + Drizzle)
1. **تنظیمات اتصال هنگام راه‌اندازی سرور:**
   ```ts
   db.pragma('journal_mode = WAL');
   db.pragma('foreign_keys = ON');
   db.pragma('busy_timeout = 5000');
   db.pragma('synchronous = NORMAL');
   ```
2. **لایهٔ Repository:** تمام کوئری‌ها پشت `repositories/`؛ تاریخ‌ها `integer` (`mode: 'timestamp_ms'`)؛ JSON به‌صورت متن معتبرشده با `zod`؛ ارجاع فایل‌ها فقط با **کلید Storage** (نه مسیر مطلق).
3. **مسیرها و اسلاگ‌ها:** تمام `slug`ها، کلیدهای Storage و نام فایل‌ها روی دیسک **فقط ASCII** (`[a-z0-9-]`).
4. **Migrationها** با `drizzle-kit` تولید و در ریپو نگهداری می‌شوند؛ اجرای خودکار هنگام استارت سرور.

### ۵.۳ ساختار کلیدهای Storage
```text
brands/<brand-slug>/references/<file>
brands/<brand-slug>/episodes/<episode-slug>/audio/<file>
brands/<brand-slug>/episodes/<episode-slug>/assets/<shot-key>/<file>
brands/<brand-slug>/episodes/<episode-slug>/out/{final.mp4,cover.png,caption.txt}
brands/<brand-slug>/episodes/<episode-slug>/archive/<file>
```
ریشهٔ فیزیکی: `data/` (کلید Storage نسبت به این ریشه است).

---

## ۶. MCP محلی استودیو (اتصال تمیز ایجنت به سرور)

- **نوع:** پروسهٔ `stdio` (`studio/mcp`) که ایجنت اجرا می‌کند و **فقط واسط HTTP** به سرور است (هیچ دسترسی مستقیم به DB یا Storage ندارد).
- **کشف توکن:** سرور هنگام استارت توکن تصادفی را در `data/.runtime/session.json` (`{ port, token, startedAt }`) می‌نویسد؛ پروسهٔ MCP آن را می‌خواند. اگر سرور خاموش باشد، ابزارها خطای واضح «سرور استودیو اجرا نیست» برمی‌گردانند.

| ابزار MCP | عملکرد |
| :--- | :--- |
| `list_brands()` | فهرست برندها (slug, name, handle). |
| `get_brand_context(slug)` | پروفایل نسخهٔ فعال برند + نمونه‌های طلایی + فهرست عنوان و هوک قسمت‌های قبلی (جلوگیری از تکرار موضوع). |
| `create_episode(slug, title)` | ساخت قسمت جدید (تخصیص `episode_number` و `slug`). |
| `get_episode(id)` | وضعیت مرحله‌به‌مرحله، سناریو، وضعیت تأیید، کپشن و `artifacts`. |
| `save_script(id, script)` | اعتبارسنجی با `zod` (`Script` + `forbiddenMentions` + `contentRules`)، ذخیره، hash، **ریست `script_approved = false`** و ابطال مراحل `audio`, `timestamps`, `assets`, `video`. |
| `request_media(id, shots)` | ثبت شات‌لیست (`Shot[]` با `maxCredits` اختیاری، پیش‌فرض `null` = بدون سقف) و صف‌گذاری `media_gen` از مسیر `MediaProvider` (فقط اگر سناریو تأیید شده؛ کش با `input_hash`؛ ثبت در `cost_ledger`). |
| `register_media(jobId, filePath)` | *(فقط مسیر B)* تحویل فایل تولیدشده توسط ایجنت به سرور. |
| `get_job_status(jobId)` | وضعیت و درصد پیشرفت. |

### ۶.۱ تأیید سناریو
- **تأیید فقط توسط انسان** و فقط از پنل (یا در فاز ۱ از CLI: `pnpm studio approve <episodeId>`). ایجنت **هیچ ابزاری برای تأیید** ندارد.

> **قانون اسکیل:** پس از پیاده‌سازی MCP استودیو، `.agents/skills/cognitive-reels/SKILL.md` به‌روز می‌شود تا به‌جای خواندن مستقیم فایل‌ها، از ابزارهای Studio MCP استفاده کند (و در مسیر B، `flow-mcp` را فقط برای جاب‌هایی که سرور ساخته صدا بزند).

---

## ۷. مدل داده، `input_hash` و اسکیماها

### ۷.۱ جدول‌های SQLite (`studio.db`)

| جدول | ستون‌های کلیدی | قیدها |
| :--- | :--- | :--- |
| `brands` | `id`, `slug`, `name`, `handle`, `active_version_id`, `created_at` | `UNIQUE(slug)` |
| `brand_versions` | `id`, `brand_id`, `version_number`, `profile_json` (resolve‌شده), `source_json` (ورودی خام با `extends`), `preset_hash`, `created_at` | `UNIQUE(brand_id, version_number)` |
| `episodes` | `id`, `brand_id`, `brand_version_id`, `slug`, `episode_number`, `title`, `format_id`, `script_json`, `script_hash`, `script_approved`, `script_approved_at`, `shots_json`, `cover_props_json`, `caption`, `hashtags_json`, `planned_date`, `published_at`, `post_url`, `manual_metrics_json`, `created_at`, `updated_at` | `UNIQUE(brand_id, slug)`, `UNIQUE(brand_id, episode_number)` |
| `episode_steps` | `id`, `episode_id`, `step` (`script`/`audio`/`timestamps`/`assets`/`cover`/`video`/`package`), `status` (`pending`/`running`/`done`/`failed`/`stale`), `input_hash`, `error`, `updated_at` | `UNIQUE(episode_id, step)` |
| `artifacts` | `id`, `episode_id`, `step`, `shot_key` (اختیاری), `storage_key`, `sha256`, `mime_type`, `size_bytes`, `duration_ms`, `input_hash`, `is_current`, `job_id`, `created_at` | ایندکس `(episode_id, step, is_current)` |
| `jobs` | `id`, `episode_id`, `type` (`tts`/`align`/`media_gen`/`render_cover`/`render_video`/`package`), `status` (`queued`/`running`/`done`/`failed`/`needs_review`/`cancelled`), `priority`, `progress_pct`, `input_hash`, `payload_json`, `attempts`, `provider`, `account_label`, `external_job_id`, `error`, `created_at`, `started_at`, `finished_at`, `updated_at` | ایندکس `(status, type)` |
| `cost_ledger` | `id`, `brand_id`, `episode_id`, `job_id`, `provider`, `account_label`, `unit_type` (`flow_credits`/`tts_chars`/`api_usd`/...), `units`, `estimated_cost_usd` (اختیاری), `created_at` | — |
| `settings` | `key`, `value_json` (مثل `activeFlowAccountLabel`, `mediaQueuePaused`) | `PRIMARY KEY(key)` |

- **نسخه‌بندی artifacts:** تولید مجدد یک مرحله، نسخهٔ قبلی را `is_current = false` می‌کند (فایل حذف نمی‌شود). پاک‌سازی نسخه‌های غیرجاری فقط با دستور دستی (`pnpm studio gc --older-than 30d`) انجام می‌شود.

### ۷.۲ تعریف دقیق `input_hash`
- **سریال‌سازی کانونیکال:** پیش از hash، JSON با **ترتیب کلید ثابت** (canonical JSON / sorted keys) سریال‌سازی و با `sha256` hash می‌شود.

| مرحله | ورودی‌های `input_hash` |
| :--- | :--- |
| `audio` | متن نریشن نرمال‌شده + `pronunciation` + `ttsModel` + `voice` + `tempo` + `stylePrompt` + نسخهٔ نرمال‌ساز |
| `timestamps` | `sha256` فایل صوتی + متن نریشن + مدل Gemini ترنسکرایب + نسخهٔ الگوریتم تطبیق |
| `assets` *(هر شات)* | `Shot` کامل (پرامپت، نوع، مدت، مدل) + `videoStylePrompt`/`coverStylePrompt` برند + `sha256` تصاویر مرجع + `provider` |
| `cover` | `CoverProps` + توکن‌های بصری برند + `sha256` عکس خام کاور + hash کد قالب کاور + hash فایل فونت‌ها |
| `video` | `VideoProps` + `sha256` صدا و تایم‌کد + `sha256` همهٔ اسِت‌ها + hash `bundle` Remotion |

- **تغییر `script_hash`** همهٔ مراحل وابسته را `stale` می‌کند؛ مراحلی که `input_hash` آن‌ها تغییر نکرده (مثلاً شاتی که پرامپتش ثابت مانده) از کش استفاده می‌کنند و دوباره کردیت مصرف نمی‌کنند.

### ۷.۳ اسکیمای پروفایل برند (`BrandProfile` در `packages/schema`)

- `version` در JSON نیست (فقط در `brand_versions`).
- تنظیمات سراسری سرویس‌ها (endpoint، کلیدها) در `.env`؛ برند فقط `provider` و `model` را انتخاب می‌کند.
- **`extends` هنگام ذخیره resolve می‌شود:** پروفایل نهایی (preset + override به‌صورت deep-merge) در `profile_json` ذخیره و hash preset در `preset_hash` ثبت می‌شود؛ تغییر بعدی یک preset هرگز قسمت‌های قبلی را بی‌صدا تغییر نمی‌دهد (فقط با ذخیرهٔ نسخهٔ جدید برند اعمال می‌شود).
- هیچ فیلدی برای سقف تعداد کلیپ وجود ندارد؛ تنها `media.maxCreditsPerScene` به‌صورت اختیاری (`number | null`، پیش‌فرض `null` = بدون سقف) برای وارد کردن سقف دلخواه توسط کاربر تعریف می‌شود.

```json
{
  "slug": "bugezehn",
  "extends": "preset:fa-edu-explainer",
  "identity": {
    "name": "باگ ذهن",
    "handle": "@bugezehn",
    "language": "fa",
    "niche": "خطاهای شناختی و روانشناسی تصمیم‌گیری"
  },
  "contentRules": {
    "targetDurationSec": 40,
    "hookMaxSec": 3,
    "cutIntervalSec": [2, 4],
    "forbiddenMentions": ["نام کتاب", "نام نویسنده"],
    "ctaStyle": "محترمانه و ارزشمند برای گیرنده",
    "maxHashtags": 8
  },
  "tone": {
    "style": "محاوره‌ای، گرم، شفاف و پرانرژی"
  },
  "formats": {
    "allowed": ["ExplainerReel"],
    "default": "ExplainerReel"
  },
  "cover": {
    "template": "paper-torn",
    "displayFont": "Lalezar",
    "bodyFont": "Vazirmatn",
    "brandFooter": "باگ ذهن",
    "colors": {
      "background": "#FAE7CE",
      "ink": "#17171A",
      "badgeBg": "#093B8D",
      "badgeText": "#FAF5EC",
      "accentPrimary": "#BE3723",
      "accentSecondary": "#D6941E"
    },
    "layout": {
      "headlineTop": 108,
      "headlineToBadgeGap": 18
    }
  },
  "video": {
    "captions": {
      "style": "word-highlight",
      "position": "lower-third",
      "font": "Vazirmatn"
    },
    "motionPreset": "tactile-soft",
    "transitions": "soft-cut",
    "music": {
      "style": "ملایم و بی‌کلام",
      "duckDb": -6
    }
  },
  "audio": {
    "source": "tts",
    "ttsModel": "gemini-3.8-flash-tts",
    "voice": "Bodi",
    "tempo": 1.12,
    "stylePrompt": "لحن محاوره‌ای، گرم، شفاف و پرانرژی مناسب ریلز فارسی",
    "pronunciation": {
      "Decoy": "دیکوی"
    },
    "loudnessLufs": -14
  },
  "media": {
    "imageProvider": "flow-mcp",
    "videoProvider": "flow-mcp",
    "preferredVideoModel": "default",
    "preferredImageModel": "default",
    "videoResolution": "720p",
    "maxCreditsPerScene": null,
    "fallbackProvider": null,
    "videoStylePrompt": "Handcrafted polymer-clay stop-motion miniature diorama, warm studio lighting, no text",
    "coverStylePrompt": "Tactile handmade papercraft/matte clay miniature on seamless warm cream #F8EAD5 backdrop, top 42% empty, no text",
    "referenceAssetKeys": ["brands/bugezehn/references/cover-ref.jpg"]
  },
  "examples": {
    "approvedEpisodeSlugs": ["01-decoy-effect"]
  }
}
```

### ۷.۴ اسکیماهای تولید (`packages/schema`)

> مقادیر زمانی همه به **میلی‌ثانیه** و ابعاد به پیکسل‌اند. شناسه‌ها (`id`, `shotKey`) ASCII هستند.

#### `Script` (خروجی ایجنت ← `save_script`)
```ts
Script = {
  title: string;                     // عنوان فارسی قسمت
  hook: string;                      // جملهٔ هوک (باید در segment اول باشد)
  segments: Array<{                  // نریشن به ترتیب پخش
    id: string;                      // "s01", "s02", ...
    text: string;                    // متن فارسی نریشن (منبع زیرنویس)
    emphasis?: string[];             // کلماتی که در زیرنویس/کاینتیک برجسته شوند
  }>;
  scenes: Array<{                    // بصری‌ها به ترتیب پخش
    id: string;                      // "sc01", ...
    segmentIds: string[];            // نریشن‌هایی که این صحنه رویشان پخش می‌شود (پیوسته و مرتب)
    kind: "clip" | "still" | "kinetic-text" | "title-card";
    shotKey?: string;                // الزامی برای clip و still → ارجاع به Shot
    onScreenText?: string;           // الزامی برای kinetic-text و title-card (رندر با Remotion)
    motion?: "kenburns-in" | "kenburns-out" | "pan" | "none";  // برای still
  }>;
  cta: string;
  caption: string;                   // کپشن پست
  hashtags: string[];                // ≤ contentRules.maxHashtags
}
```
**قواعد اعتبارسنجی:** هر `segment` دقیقاً به یک `scene` تعلق دارد؛ ترتیب `segmentIds` صحنه‌ها پیوسته است؛ هیچ متنی از `forbiddenMentions` در `segments`، `onScreenText`، `caption` و `hashtags` نیست؛ تخمین مدت نریشن (≈ تعداد کلمات / سرعت گفتار × `tempo`) در بازهٔ `targetDurationSec ± 25%` است (هشدار، نه خطا).

#### `Shot` (← `request_media`)
```ts
Shot = {
  shotKey: string;                   // "shot-01"
  type: "video" | "image";
  prompt: string;                    // پرامپت انگلیسی؛ سبک برند خودکار به انتهایش اضافه می‌شود
  aspectRatio: "9:16";
  durationSec?: number;              // فقط video: 3..15
  model?: string;                    // پیش‌فرض: media.preferredVideoModel/ImageModel
  referenceAssetKeys?: string[];     // ≤ 3
  chainFromShotKey?: string;         // فریم اول = فریم آخر شات دیگر
  variants?: number;                 // پیش‌فرض 1
  maxCredits?: number | null;        // اختیاری؛ null یا خالی = مقدار برند یا حالت بدون سقف
}
```
سرور هنگام تبدیل به `flow_generate` مقدار مؤثر `max_credits` را برابر `Shot.maxCredits ?? brand.media.maxCreditsPerScene ?? 1000000` می‌گذارد (بنابراین در حالت خالی/بدون سقف، محدودیت پیش‌فرض `25` در `flow-mcp` اعمال نمی‌شود) و `on_screen_text` را `false` نگه می‌دارد.

#### `CoverProps`
```ts
CoverProps = {
  template: "paper-torn" | "dark-editorial" | "magazine-frame" | "bold-poster"; // فاز ۱: paper-torn, dark-editorial | فاز ۳: magazine-frame, bold-poster
  headline: string;                  // متن فارسی اصلی (رندر با Remotion)
  highlightWords?: string[];         // کلمات رنگی با accentPrimary
  badgeText?: string;                // مثلاً «خطای شناختی #۱»
  episodeLabel?: string;
  rawImageKey: string;               // کلید Storage تصویر خام بدون متن
  // رنگ‌ها، فونت‌ها و layout از BrandProfile.cover تزریق می‌شوند (نه در اینجا)
}
```

#### `VideoProps` (ساخته‌شده توسط سرور از Script + تایم‌کد + اسِت‌ها؛ ورودی فرمت‌های Remotion)
```ts
VideoProps = {
  format: "ExplainerReel" | "ListicleReel"; // فاز ۱: ExplainerReel | فاز ۳: ListicleReel
  fps: 30;
  width: 1080; height: 1920;
  durationMs: number;                // = پایان صدای نریشن + tail (مثلاً 800ms)
  brand: {                           // زیرمجموعهٔ resolve‌شدهٔ BrandProfile
    colors: Record<string, string>;
    displayFont: string; bodyFont: string;
    captions: BrandProfile["video"]["captions"];
    motionPreset: string; transitions: string;
    handle: string;
  };
  audio: {
    narrationKey: string;
    musicKey?: string;
    sfx?: Array<{ key: string; atMs: number; gainDb?: number }>;
    duckDb: number;
  };
  captions: Array<{ text: string; startMs: number; endMs: number; segmentId: string; emphasis?: boolean }>; // سطح کلمه
  scenes: Array<{
    id: string;
    kind: "clip" | "still" | "kinetic-text" | "title-card";
    startMs: number; endMs: number;  // از تایم‌کد اولین کلمهٔ اولین segment تا شروع صحنهٔ بعد
    assetKey?: string;
    text?: string;
    motion?: string;
  }>;
  showSafeZoneGuides?: false;        // فقط در پیش‌نمایش true
}
```
**قاعدهٔ زمان‌بندی:** `startMs` هر صحنه = `startMs` اولین کلمهٔ اولین segment آن؛ `endMs` = `startMs` صحنهٔ بعد (صحنهٔ آخر تا `durationMs`). کلیپ‌های کوتاه‌تر از بازهٔ صحنه، روی فریم آخر freeze یا با سرعت کمتر پخش می‌شوند (تنظیم فرمت).

---

## ۸. صف کار، رندر ایزوله و صدا (Execution Engine)

### ۸.۱ صف داخلی (`jobs`) — از فاز ۱
- **بازیابی هنگام شروع سرور (Restart Recovery):**
  ```sql
  UPDATE jobs SET status = 'queued'
  WHERE status = 'running' AND type IN ('tts', 'align', 'render_cover', 'render_video', 'package');

  UPDATE jobs SET status = 'needs_review'
  WHERE status = 'running' AND type = 'media_gen';
  ```
  *(کارهای `media_gen` ناتمام هرگز خودکار تکرار نمی‌شوند تا کردیت دوبار مصرف نشود. اگر `external_job_id` موجود باشد، پنل دکمهٔ «بررسی وضعیت در Flow» دارد که با `flow_wait`/`flow_download` نتیجه را بدون تولید مجدد بازیابی می‌کند.)*
- **سقف هم‌زمانی:** `render_*`: ۱ · `media_gen`: **۱ (سریال)** · `tts`/`align`: ۲.
- **توقف صف مدیا:** با خطای اتمام کردیت، `settings.mediaQueuePaused = true` تا اپراتور اکانت را عوض کند.
- **لغو کار:** امکان لغو از پنل/CLI و ارسال سیگنال توقف به پروسهٔ فرزند.

### ۸.۲ موتور رندر Remotion در پروسهٔ جداگانه
- `@remotion/renderer` (`bundle`, `selectComposition`, `renderStill`, `renderMedia`) در یک **child process** اجرا می‌شود و پیشرفت/لاگ را با **IPC** به سرور می‌فرستد. پروسهٔ رندر به DB دسترسی ندارد.
- **`bundle()` کش می‌شود** و فقط با تغییر کد compositionها دوباره ساخته می‌شود (hash آن وارد `input_hash`).
- **فونت‌های محلی:** فایل‌های `Vazirmatn` و `Lalezar` (و فونت‌های برندهای بعدی) در `remotion/public/fonts/` قرار می‌گیرند و با `@remotion/fonts` (`loadFont`) بارگذاری می‌شوند؛ رندر به اینترنت وابسته نیست. `@remotion/google-fonts` حذف می‌شود.
- **زیرنویس فارسی:** هایلایت و انیمیشن فقط **در سطح کلمه** (هر کلمه یک span کامل). تقسیم حرف‌به‌حرف ممنوع است (اتصال حروف و نیم‌فاصله خراب می‌شود). `direction: rtl` در همهٔ لایه‌های متنی.
- **پیش‌نمایش زنده:** `@remotion/player` در پنل.
- **گرید `3:4` و Safe Zone:** سوییچ پیش‌نمایش `9:16` و `3:4` (`1080×1440` میانی) + راهنمای Safe Zone (۱۴٪ بالا، ۳۵٪ پایین).

### ۸.۳ زنجیرهٔ صدا و تایم‌کد
1. **نرمال‌ساز متن فارسی پیش از TTS:** اعداد و تاریخ به حروف، اصلاح نیم‌فاصله، علائم مکث، اعمال `pronunciation` برند. نرمال‌ساز نسخه‌دار است (`NORMALIZER_VERSION`).
2. **تولید صدا (یا آپلود ضبط انسانی):** Gemini TTS با تنظیمات برند (منطق `scripts/generate-tts.mjs` به `TtsProvider` منتقل می‌شود) + نرمال‌سازی بلندی (`-14 LUFS`، true peak `< -1 dBTP`) با FFmpeg.
3. **تایم‌کد با Gemini:** منطق `scripts/transcribe-gemini.mjs` به سرویس `align` منتقل می‌شود؛ خروجی کلمه‌ای Gemini با **متن اصلی نریشن** تطبیق ترتیبی (Sequence Alignment) داده می‌شود و **متن زیرنویس همیشه از اسکریپت** گرفته می‌شود (نه از ترنسکرایب) تا غلط املایی وارد زیرنویس نشود. ویرایشگر سادهٔ تایم‌کد در پنل.

---

## ۹. امنیت سرور محلی و پشتیبان‌گیری

### ۹.۱ امنیت `localhost`
- بایند فقط روی `127.0.0.1`.
- **بررسی `Host`:** فقط `127.0.0.1:PORT` یا `localhost:PORT`.
- **بررسی `Origin`:** فقط آدرس پنل (و در توسعه پورت Vite)؛ **`CORS: *` هرگز**.
- **توکن تصادفی اجرا:** هنگام استارت ساخته می‌شود؛
  - **پنل (تولید):** سرور فایل‌های build پنل را خودش سرو می‌کند و توکن را در `index.html` تزریق می‌کند.
  - **پنل (توسعه):** Vite با `server.proxy` درخواست‌ها را به سرور می‌فرستد و توکن را از `data/.runtime/session.json` می‌خواند.
  - **MCP:** از `data/.runtime/session.json` (بخش ۶).
- **آپلود و مسیر فایل:** `path.resolve` داخل `data/` (ضد Path Traversal) + محدودیت MIME و حجم. در `register_media` فقط مسیرهای داخل پوشهٔ دانلود `flow-mcp` یا `data/inbox/` پذیرفته می‌شوند.
- **کلیدهای API:** فقط در `.env`؛ هرگز در DB یا فرانت.

### ۹.۲ پشتیبان‌گیری
- `data/` در `.gitignore`.
- **بکاپ روزانه:** `scripts/backup-db.mjs` با `VACUUM INTO` روی `studio.db` + همگام‌سازی `data/brands/` به مسیر بکاپ خارجی/ابری، نگهداری ۷ نسخه. زمان‌بندی با **Windows Task Scheduler** (دستور ثبت در README). یک بار تست واقعی بازیابی در پایان فاز ۱.

---

## ۱۰. ساختار نهایی Monorepo

```text
create-social/
├── package.json                # pnpm workspaces root + اسکریپت‌های کلی
├── pnpm-workspace.yaml
├── .env.example
├── packages/
│   ├── schema/                 # zod: BrandProfile, Script, Shot, CoverProps, VideoProps, canonical hash
│   └── providers/              # MediaProvider (flow-mcp adapter + higgsfield interface), TtsProvider, TranscribeProvider (Gemini), StorageAdapter
├── presets/                    # الگوهای پایهٔ برند (fa-edu-explainer.json, ...)
├── brands-seed/                # JSON اولیهٔ برندها برای seed (bugezehn.json, brand-two.json)
├── remotion/
│   ├── public/fonts/           # فونت‌های محلی
│   └── src/
│       ├── cover-system/       # قالب‌های کاور پارامتریک (فاز ۱: paper-torn, dark-editorial؛ فاز ۳: magazine-frame, bold-poster)
│       ├── formats/            # فرمت‌های ویدیوی پارامتریک (فاز ۱: ExplainerReel؛ فاز ۳: ListicleReel)
│       ├── shared/             # CaptionsEngine فارسی، KenBurns، ProgressBar، SafeZoneGuides
│       └── legacy/ep01/        # آرشیو قسمت ۱ (Legacy-Ep01)
├── studio/
│   ├── server/                 # Express + Drizzle + Repositories + Job Queue + Render Child Process + SSE + CLI
│   ├── mcp/                    # Studio MCP (stdio → HTTP proxy)
│   └── web/                    # Vite + React 19 + TS + Tailwind RTL + @remotion/player
├── scripts/                    # backup-db.mjs, migrate-bugezehn.mjs (+ اسکریپت‌های قدیمی تا انتقال کامل)
├── data/                       # خارج از Git: studio.db + brands/<slug>/... + .runtime/
└── .agents/skills/cognitive-reels/
```

---

## ۱۱. نقشهٔ راه اجرایی (۳ فاز)

### فاز ۰: آماده‌سازی (پیش‌نیاز فاز ۱)
- ساخت `.gitignore` و commit اولیه (قبل از هرگونه جابه‌جایی).
- راه‌اندازی `pnpm` workspaces، TypeScript مشترک، `vitest`.

### فاز ۱: هستهٔ داینامیک، دیتابیس، صف کار و تست ۲ برند
- `packages/schema` (همهٔ اسکیماهای بخش ۷.۳ و ۷.۴ + canonical hash) و `presets/`.
- `SQLite + Drizzle` (شروط ۵.۲، همهٔ جدول‌های ۷.۱) + `scripts/backup-db.mjs`.
- `StorageAdapter` (دیسک محلی)، صف کار داخلی با Restart Recovery، رندر در child process با IPC.
- `TtsProvider` و سرویس `align` (Gemini) با انتقال منطق اسکریپت‌های موجود + نرمال‌ساز فارسی.
- ارتقای `remotion/`: **۲ قالب کاور متضاد** (`paper-torn` و `dark-editorial`) و **۱ فرمت ویدیوی پارامتریک** (`ExplainerReel`)، فونت‌های محلی، CaptionsEngine فارسی؛ انتقال قسمت ۱ به `legacy/`.
- **CLI فاز ۱** (چون پنل هنوز نیست): `pnpm studio <command>` با دستورات `brand:seed`، `episode:create`، `script:set <file>`، `approve`، `run <step>`، `jobs`، `cancel`.
- مهاجرت `@bugezehn` و آرشیو قسمت ۱ (بخش ۲.۱) با `scripts/migrate-bugezehn.mjs`.
- **برند دوم آزمایشی فقط با JSON** (بدون پنل و بدون کد اختصاصی)، از نظر بصری **متضاد** با باگ ذهن (پالت تیره، قالب کاور دیگر، فونت و صدای دیگر). چون `MediaProvider` در فاز ۲ است، اسِت‌های این برند در فاز ۱ **دستی** (فایل محلی) تأمین و با CLI ثبت می‌شوند.
- **معیار پایان فاز ۱:** هر دو برند کاور `PNG` و ویدیوی `MP4` را کاملاً داینامیک و بدون هیچ کد مخصوص برند (خارج از `legacy/`) رندر می‌کنند + تست بازیابی بکاپ موفق.

### فاز ۲: پنل لوکال فارسی (RTL)، MCP استودیو و دروازهٔ واحد مدیا
- **Spike کوچک اتصال مستقیم سرور به `flow-mcp`** (بخش ۴.۱): بررسی امکان مسیر A؛ در غیر این صورت استفاده از جریان اصلی پیش‌بینی‌شده (لاگین مرورگر + `flow-mcp` از طریق ایجنت / مسیر B).
- امنیت `localhost` (`Host`، `Origin`، توکن، بدون `CORS *`).
- **Studio MCP** (همهٔ ابزارهای بخش ۶) + `MediaProvider` (یک اکانت فعال، صف سریال، توقف هنگام اتمام کردیت، **سقف کردیت اختیاری** با پیش‌فرض بدون سقف، ثبت در `cost_ledger`) + به‌روزرسانی اسکیل.
- پنل وب فارسی `studio/web`:
  - داشبورد و فرم ساخت/ویرایش برند (`references/`، `pronunciation`، نسخه‌ها، و **فیلد اختیاری ماکزیمم کردیت** — خالی = بدون سقف)
  - استودیوی زندهٔ کاور با `@remotion/player` و سوییچ `9:16` / `3:4` + رندر ۱-کلیکی
  - فضای کار قسمت: خط زمانی `episode_steps`، ویرایشگر سناریو/کپشن/هشتگ، **دکمهٔ تأیید سناریو**، TTS، تطبیق تایم‌کد و ویرایشگر دستی آن
  - نوار وضعیت Flow: اکانت فعال، کردیت باقی‌مانده (`flow_status`)، دکمهٔ «اکانت را عوض کردم، ادامه بده».

### فاز ۳: کیفیت، قالب‌های تکمیلی، بستهٔ خروجی و برندهای ۳ تا ۸
- افزودن **۲ قالب کاور باقیمانده** (`magazine-frame` و `bold-poster`) و **فرمت دوم ویدیو** (`ListicleReel`).
- QA خودکار با FFmpeg (مدت، رزولوشن، `-14 LUFS`) + چک کپشن (تعداد هشتگ، `forbiddenMentions`) + هشدار بازبینی چشمی «متن ناخواسته در تصویر AI».
- گزارش مصرف (`cost_ledger`) به تفکیک برند و اکانت Flow (فقط گزارش).
- **بستهٔ خروجی آماده آپلود دستی** (پوشه/zip: `final.mp4` + `cover.png` + `caption.txt`) + ثبت دستی انتشار و آمار ۷ روزه (اختیاری).
- افزودن برندهای ۳ تا ۸ در پنل.

### فاز ۴: تولید هوشمند سناریو/دکوپاژ، استودیوی صدا و اتوماسیون کامل دو-دروازه‌ای
> فازهای ۰ تا ۳ تکمیل و تأیید شده‌اند. جزئیات کامل معماری، اسکیماها، اتصال مستقیم سرور به `flow-mcp` و طراحی پنل ۴مرحله‌ای فاز ۴ در سند مستقل **`PHASE4_SPEC.md`** قرار دارد.

---

## ۱۲. راهنمای شروع در چت جدید (Handoff Prompt)

> برای ادامه با **فاز ۴** در یک چت جدید، از پرامپت بخش ۱۱ فایل `PHASE4_SPEC.md` استفاده کن.
