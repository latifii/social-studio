---
name: cognitive-reels
description: Produces high-retention vertical Instagram Reels (9:16) for any brand configured in Local Multi-Brand Reels Studio via Studio Local MCP, Gemini TTS/Alignment, flow-mcp (browser session), and parametric Remotion templates.
---

# Dynamic Multi-Brand Reels Studio — Production Skill

This skill guides the Agent when creating scripts, planning shots, or generating Flow assets for **any brand** registered in the Local Multi-Brand Reels Studio.

## Absolute Source-of-Truth Rules

1. **Never touch `studio.db` or `data/brands/...` directly.** All brand context, scripts, shots, and media registrations go strictly through **Studio Local MCP** (`create-social-studio-mcp`).
2. **Respect Brand Rules Dynamically:** Always fetch the brand's active profile via `get_brand_context(slug)` first and strictly follow its `identity`, `tone`, `contentRules` (`targetDurationSec`, `hookMaxSec`, `cutIntervalSec`, `forbiddenMentions`, `ctaStyle`, `maxHashtags`), `formats`, and `media` style prompts.
3. **Human-Only Script Approval:** The Agent has **no** tool to approve scripts. After `save_script`, instruct the operator to review and click **«تأیید سناریو»** in the Local Web Studio (`studio/web`) before requesting paid video generation.
4. **No Text in AI Media:** Every prompt sent to `flow-mcp` must be **text-free** (`on_screen_text: false`). All Persian headlines, badges, kinetic text, and word-level captions are rendered by Remotion.

---

## Studio Local MCP Tools

| Tool | Purpose |
| :--- | :--- |
| `list_brands()` | List all configured brands (`slug`, `name`, `handle`). |
| `get_brand_context(slug)` | Read active `BrandProfile`, golden `examples`, and `previousEpisodes` (titles & hooks to avoid topic repetition). |
| `create_episode(slug, title, episodeSlug?)` | Create a new episode in the database. |
| `get_episode(id)` | Inspect current step statuses, script, `scriptApproved`, and `artifacts`. |
| `save_script(id, script)` | Validate (`zod` + `forbiddenMentions` + contiguous scenes) and save `Script`. Resets `scriptApproved = false`. |
| `request_media(id, shots)` | Queue `media_gen` jobs through `MediaProvider` Gate (requires `scriptApproved = true`, applies `input_hash` caching, computes `resolvedPrompt` and effective `max_credits`). |
| `register_media(jobId, filePath, externalJobId?, creditsSpent?)` | Deliver a downloaded `flow-mcp` asset back to the server so it is stored, hashed, and recorded in `cost_ledger`. |
| `get_job_status(jobId)` | Poll job status/progress. |
| `sync_flow_status(connected, creditsRemaining?, message?)` | Update the Flow status bar in the Web UI from `flow_status`. |

---

## End-to-End Production Workflow

### Stage 1: Load Brand Context & Avoid Repetition
1. Call `list_brands()` and `get_brand_context(slug)`.
2. Review `previousEpisodes` (titles + hooks) and `examples.approvedEpisodeSlugs` so the new episode is fresh and matches the brand's tone.
3. Call `create_episode(slug, title)` to obtain `episodeId`.

### Stage 2: Write & Save Structured Script
1. Build a `Script` matching `@studio/schema`:
   - `title`, `hook`, `segments[]` (`id`, `text`, `emphasis?`), `scenes[]` (`id`, `segmentIds`, `kind`: `'clip' | 'still' | 'kinetic-text' | 'title-card'`, `shotKey?`, `onScreenText?`, `motion?`), `cta`, `caption`, `hashtags[]`.
   - Ensure every `segment` belongs to exactly one `scene` in contiguous order, zero `forbiddenMentions` appear anywhere, and `hashtags.length <= contentRules.maxHashtags`.
2. Call `save_script(episodeId, script)`.
3. **Stop and ask the operator** to review the script in the Web Studio and click **«تأیید سناریو»** (`Approve`).

### Stage 3: Audio-First TTS & Alignment (in Web Studio / Server)
- The operator runs **TTS** (with Persian normalizer + brand `pronunciation`) and **Gemini Alignment** (or uploads human voiceover and fine-tunes timestamps) in the Web Studio.

### Stage 4: Media Generation via `MediaProvider` Gate + `flow-mcp` (Path B)
1. Confirm `get_episode(episodeId)` shows `scriptApproved === true`.
2. Call `flow_status` and pass the result to `sync_flow_status(...)` so the Web Studio shows live Flow credits.
   - If `flow_status` shows not signed in or 0 credits, pause and ask the operator to sign into the next Flow account in Chrome and click **«اکانت را عوض کردم، ادامه بده»** in the Web Studio.
3. **Preserve Characters Across Episodes:**
   - Call `flow_characters` to check existing saved characters in the Flow project.
   - When a recurring character appears in a shot, pass `'asset:<character_title>'` in `reference_images` (and `outfit` if their clothes differ) on `flow_generate`. Do **not** chain shots to each other (`chain_previous` / `reference_previous`), so each shot stays independent while characters remain consistent across episodes.
   - If a brand needs a new recurring character, create it once with `flow_character` so future episodes can reuse it.
4. **Write Detailed, Cinematic Prompts:**
   - Every `Shot.prompt` sent to `request_media` must be rich and specific in English, covering:
     - **Subject & Action:** exact pose, expression, and movement.
     - **Shot & Camera:** framing (close-up, medium, wide), angle, and camera move (slow push-in, pan, static).
     - **Environment & Atmosphere:** setting, depth, foreground/background details, mood.
     - **Lighting & Color:** light direction, contrast, shadows, and palette aligned with the brand's `videoStylePrompt`.
5. Call `request_media(episodeId, shots)` with `Shot[]` (optional `maxCredits`; omit/`null` to respect brand default or unlimited).
6. For each item in `createdJobs`:
   - Run `flow_generate` using the server-returned `resolvedPrompt`, `max_credits: item.maxCredits`, `on_screen_text: false`, and any character `reference_images` / `outfit`.
   - Wait via `flow_wait` and download via `flow_download`.
   - Call `register_media(job.id, downloadedFilePath, externalJobId, creditsSpent)`.

### Stage 5: Cover & Video Render (in Web Studio)
- The operator sets cover headline/badge/template (`paper-torn` or `dark-editorial`), previews both `9:16` and `3:4` safe zones in `@remotion/player`, and triggers 1-click **Render Cover** and **Render Video** (`ExplainerReel`).
