---
name: cognitive-reels
description: Produces high-retention vertical Instagram Reels (9:16) about cognitive biases with per-episode handcrafted clay stop-motion characters, Audio-First Google AI Studio voiceover (via flow-mcp), Google Flow visuals, and Remotion motion graphics. Use when creating a new cognitive bias episode, writing a Reels scenario, or running the automated video production pipeline.
---

# Cognitive Biases Instagram Reels — Audio-First Pipeline

This skill defines the end-to-end production workflow for vertical (`9:16`, `1080x1920`, `30fps`) Instagram Reels about cognitive biases.

## Core Rules

1. **No Book/Author Mentions:** Never mention book titles or authors in the spoken script or on-screen text.
2. **Per-Episode Character:** Each episode introduces its own character tailored to the story (maintain character consistency *within* that episode via reference images).
3. **Audio-First Timing:** ALWAYS generate the narration audio FIRST, transcribe exact word/sentence timestamps, and THEN finalize scene durations and cuts to match the actual voiceover 1:1.
4. **Retention Pacing & Duration:** Aim for ~40 seconds as a flexible guideline (shorter or longer if the topic needs it). Every visual cut MUST be **2 to 4 seconds** (never exceed 5–6 seconds).
5. **Visual Variety (Angles & Settings):** Never keep the whole Reel in one location or camera angle. Vary shots (wide isometric diorama, medium, tight close-up, overhead top-down, low-angle) and shift environments across beats.
6. **Asset Budget:** Use a **maximum of 5 Google Flow video clips** per Reel; fill the remaining 2–4s beats with Google Flow images (animated via Remotion camera moves) and pure Remotion motion graphics.
7. **Respectful Share CTA:** End with a helpful, positive share prompt that adds value to the receiver (e.g., «اینو بفرست برای دوستات، تا دفعه بعد تو تله قیمت‌ها نیفتن» — never patronizing or mocking).
8. **Approval Gate:** Present the Persian narration script first. Do NOT generate paid video clips until the scenario is approved and the audio timing is locked.

## Visual Style Profile

- **Style:** **Handcrafted Clay Stop-Motion (Claymation)** — tactile sculpted polymer-clay characters and miniature diorama sets with subtle thumbprints, hand-molded imperfections, warm studio miniature lighting, macro tilt-shift shallow depth of field, and authentic stop-motion feel. No baked-in text or logos in Flow prompts.
- **Typography & Motion Graphics (Remotion):** Follow `motion-art-direction`, `vox-explainer`, `motion-effects`, `animated-chart`, and `kinetic-typography` skills. Use **Vazirmatn** Persian font + **`lucide-react`** crisp vector icons + custom animated SVG shapes (leader callouts, fishing hooks, cursors, scissors, arcs). Keep top overlays **ultra-concise (1–3 words max + icon)** with restraint so the clay footage breathes; keep bottom captions sleek and rolling (max 6 words per window).

## Tools & Libraries

| Layer | Tool / Library | Role |
| :--- | :--- | :--- |
| **Voiceover (TTS)** | `flow-mcp` → `flow_narrate` (`engine: "gemini"`) | Google AI Studio Persian TTS (0 Flow credits) |
| **Timestamps** | `flow-mcp` → `flow_transcribe` (`language: "fa"`, `words: true`) | Exact word/sentence start & end timestamps via local `whisper.cpp` |
| **Visuals (Images & Video)** | `flow-mcp` → `flow_generate`, `flow_wait`, `flow_download` | 9:16 Handcrafted Clay Stop-Motion images (0 credits) & videos (max 5/episode) |
| **Motion Graphics & Captions** | **Remotion** (`remotion-best-practices`, `remotion-captions`) | 1080×1920 React-based video composition, kinetic Persian text, cards, transitions |
| **Audio/Video Post-Processing** | **FFmpeg** (`ffmpeg` skill) | Duration probing, loudness normalization, final MP4 verification |

## Workspace Folder Layout

```text
create-social/
├── remotion/                 # Reusable Remotion project (compositions, Persian fonts, components)
├── episodes/
│   └── <episode-slug>/
│       ├── script.md         # Approved script + timestamp-synced decoupage
│       ├── audio/            # narration.m4a + timestamps.json
│       ├── assets/           # Downloaded Flow images & videos
│       └── out/              # final.mp4 (1080x1920, H.264, AAC)
```

## 6-Stage Production Pipeline

### Stage 1: Scenario & Hook Approval
- Write the 5-beat Persian narration script (Hook → Everyday Scenario → Bias Reveal & Mechanism → Practical Rule → Respectful Share CTA).
- Get user approval on the narration text.

### Stage 2: Voiceover Generation (Audio-First)
- Run `node scripts/generate-tts.mjs` using default **`gemini-3.8-flash-tts`**, voice **`Bodi`**, natural conversational Persian style, and **`--tempo 1.12`** (approved natural-pitch Reels speed).
- Save to `episodes/<slug>/audio/narration.m4a` and let the user preview/confirm if desired.

### Stage 3: Timestamp Extraction & Synced Decoupage
- Call `flow_transcribe` (`video: "<path to narration.m4a>"`, `language: "fa"`, `words: true`).
- Save timestamps to `episodes/<slug>/audio/timestamps.json`.
- Map every sentence/phrase's exact start & end seconds to 2–4s visual scenes (max 5 Flow videos + Flow images + Remotion motion graphics), ensuring varied angles and environments. Save to `episodes/<slug>/script.md`.

### Stage 4: Visual Asset Generation (Google Flow)
- Generate the required 9:16 Clay Stop-Motion images (`type: "image"`) and videos (`type: "video"`, max 5) with `flow_generate`, using `reference_images` to keep the episode's character consistent across angles/settings.
- Download all assets into `episodes/<slug>/assets/`.

### Stage 5: Motion Graphics & Assembly (Remotion)
- Follow `remotion-best-practices` and `remotion-captions`.
- Feed `narration.m4a`, `timestamps.json`, and `assets/` into the Remotion composition (`1080x1920`, 30fps).
- Render to `episodes/<slug>/out/final.mp4`.

### Stage 6: Cover Generation, QA & Delivery (Flow Image + Remotion Still + FFmpeg)
- Generate the episode's consistent `1080x1920` Instagram Reels cover following [`COVER_DESIGN_SYSTEM.md`](../../../COVER_DESIGN_SYSTEM.md) using the reusable `<BugezehnCover />` Remotion `<Still>` system (`remotion/src/cover-system/`): generate a text-free 9:16 papercraft-miniature hero image via **`flow-mcp`** (`flow_generate` with `type: "image"` + `reference_images` for style consistency, top 42% clean warm cream `#F8EAD5`), register the episode's 2-line curiosity hook + cognitive bias name in `remotion/src/cover-system/episodes.ts`, and render to `episodes/<slug>/out/cover.png`.
- Verify exact video duration, resolution (`1080x1920`), audio sync, and loudness using FFmpeg.
- Deliver both `final.mp4` and `cover.png` to the user.
