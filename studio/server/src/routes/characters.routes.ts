import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  CharacterSuggestionSchema,
  CreateCharacterInputSchema,
  UpdateCharacterInputSchema,
} from '@studio/schema';
import { DEFAULT_SCRIPT_MODEL, extractJsonObject, resolveGeminiApiKey } from '@studio/providers';
import { characters } from '../db/schema.js';
import { StudioRuntime } from '../runtime.js';
import { asyncRoute } from './helpers.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

export function createCharactersRouter(runtime: StudioRuntime): Router {
  const router = Router();

  // List characters for a brand (optionally including episode-specific characters)
  router.get('/brands/:slug/characters', (req, res) => {
    const slug = String(req.params.slug ?? '');
    const brand = runtime.ctx.brandsRepo.getBySlug(slug);
    if (!brand) {
      res.status(404).json({ error: 'Brand not found' });
      return;
    }

    const episodeId = typeof req.query.episodeId === 'string' ? req.query.episodeId.trim() : '';

    const rows = episodeId
      ? runtime.conn.db
          .select()
          .from(characters)
          .where(
            and(
              eq(characters.brandId, brand.id),
              or(isNull(characters.episodeId), eq(characters.episodeId, episodeId))
            )
          )
          .orderBy(desc(characters.createdAt))
          .all()
      : runtime.conn.db
          .select()
          .from(characters)
          .where(and(eq(characters.brandId, brand.id), isNull(characters.episodeId)))
          .orderBy(desc(characters.createdAt))
          .all();

    res.json({ characters: rows });
  });

  // Create a character manually (brand-wide or episode-specific)
  router.post('/brands/:slug/characters', (req, res, next) => {
    try {
      const slug = String(req.params.slug ?? '');
      const brand = runtime.ctx.brandsRepo.getBySlug(slug);
      if (!brand) {
        res.status(404).json({ error: 'Brand not found' });
        return;
      }

      const input = CreateCharacterInputSchema.parse(req.body);
      const episodeId = input.scope === 'episode' ? (input.episodeId ?? null) : null;
      if (input.scope === 'episode' && !episodeId) {
        res.status(400).json({ error: 'episodeId is required when scope is episode' });
        return;
      }

      const now = new Date();
      const id = randomUUID();
      const row = {
        id,
        brandId: brand.id,
        episodeId,
        scope: input.scope,
        source: input.source ?? 'manual',
        name: input.name.trim(),
        flowAssetTitle: input.flowAssetTitle.trim(),
        description: input.description.trim(),
        defaultOutfit: input.defaultOutfit.trim(),
        referenceImageKey: input.referenceImageKey ?? null,
        createdAt: now,
        updatedAt: now,
      };

      runtime.conn.db.insert(characters).values(row).run();
      res.status(201).json({ character: row });
    } catch (err) {
      next(err);
    }
  });

  // AI character suggestion (from episode script/brief or user hint)
  router.post(
    '/brands/:slug/characters/suggest',
    asyncRoute(async (req, res) => {
      const slug = String(req.params.slug ?? '');
      const brand = runtime.ctx.brandsRepo.getBySlug(slug);
      if (!brand) {
        res.status(404).json({ error: 'Brand not found' });
        return;
      }

      const body = z
        .object({
          episodeId: z.string().min(1).optional(),
          scope: z.enum(['brand', 'episode']).optional(),
          hint: z.string().max(1000).optional(),
          count: z.number().int().min(1).max(3).default(2),
        })
        .parse(req.body ?? {});

      const apiKey = resolveGeminiApiKey();
      if (!apiKey) {
        res.status(400).json({ error: 'GEMINI_API_KEY برای پیشنهاد کاراکتر با AI تنظیم نشده است.' });
        return;
      }

      let episodeContext = '';
      if (body.episodeId) {
        const ep = runtime.ctx.episodesRepo.getById(body.episodeId);
        if (ep) {
          const script = runtime.ctx.episodesRepo.parseScript(ep);
          const brief = runtime.ctx.episodesRepo.parseBrief(ep);
          episodeContext = [
            `Episode Title: ${ep.title}`,
            brief?.topic ? `Topic: ${brief.topic}` : '',
            script?.hook ? `Hook: ${script.hook}` : '',
            script?.scenes?.length
              ? `Scenes:\n${script.scenes
                  .map((s) => `- ${s.decoupage?.action || s.decoupage?.visualPrompt || s.onScreenText || ''}`)
                  .filter(Boolean)
                  .slice(0, 8)
                  .join('\n')}`
              : '',
          ]
            .filter(Boolean)
            .join('\n');
        }
      }

      const existing = runtime.conn.db
        .select()
        .from(characters)
        .where(
          body.episodeId
            ? and(
                eq(characters.brandId, brand.id),
                or(isNull(characters.episodeId), eq(characters.episodeId, body.episodeId))
              )
            : and(eq(characters.brandId, brand.id), isNull(characters.episodeId))
        )
        .all();

      const existingTitles = new Set(existing.map((c) => c.flowAssetTitle.toLowerCase()));
      const defaultScope = body.scope ?? (body.episodeId ? 'episode' : 'brand');

      const prompt = [
        `You are a creative director designing consistent recurring visual characters for Instagram Reels.`,
        `Brand: ${brand.profile.identity.name} (${brand.profile.identity.niche})`,
        `Visual Style: ${brand.profile.media.videoStylePrompt}`,
        episodeContext ? `\nEpisode Context:\n${episodeContext}` : '',
        body.hint?.trim() ? `\nUser Request/Hint:\n${body.hint.trim()}` : '',
        existing.length > 0
          ? `\nAlready existing characters (do NOT duplicate these): ${existing.map((c) => `${c.name} (${c.flowAssetTitle})`).join(', ')}`
          : '',
        `\nReturn ONLY valid JSON with this exact shape:`,
        `{ "characters": [{ "name": "Persian display name", "flowAssetTitle": "ascii_snake_case_id", "description": "Detailed English visual description (age, face, hair, expression, lighting/style) suitable for consistent AI portrait & video generation", "defaultOutfit": "English outfit description", "scope": "${defaultScope}" }] }`,
        `Generate ${body.count} distinct, memorable character(s).`,
      ]
        .filter(Boolean)
        .join('\n');

      const model = process.env.GEMINI_SCRIPT_MODEL?.trim() || DEFAULT_SCRIPT_MODEL;
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.7,
          },
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        res.status(502).json({ error: `Gemini error (${response.status}): ${errText.slice(0, 300)}` });
        return;
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      const parsedJson = JSON.parse(extractJsonObject(rawText)) as { characters?: unknown[] };
      const list = Array.isArray(parsedJson.characters) ? parsedJson.characters : [];

      const created = [];
      for (const item of list.slice(0, 4)) {
        const parsed = CharacterSuggestionSchema.safeParse(item);
        if (!parsed.success) continue;
        const cleanTitle = parsed.data.flowAssetTitle.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
        if (!cleanTitle || existingTitles.has(cleanTitle.toLowerCase())) continue;
        existingTitles.add(cleanTitle.toLowerCase());

        const scope = body.episodeId ? (body.scope ?? parsed.data.scope) : 'brand';
        const now = new Date();
        const row = {
          id: randomUUID(),
          brandId: brand.id,
          episodeId: scope === 'episode' ? (body.episodeId ?? null) : null,
          scope,
          source: 'ai',
          name: parsed.data.name.trim(),
          flowAssetTitle: cleanTitle,
          description: parsed.data.description.trim(),
          defaultOutfit: parsed.data.defaultOutfit.trim(),
          referenceImageKey: null,
          createdAt: now,
          updatedAt: now,
        };
        runtime.conn.db.insert(characters).values(row).run();
        created.push(row);
      }

      res.status(201).json({ characters: created });
    })
  );

  // Upload a manual reference portrait image for a character
  router.post(
    '/characters/:id/image',
    upload.single('file'),
    asyncRoute(async (req, res) => {
      const id = String(req.params.id ?? '');
      const existing = runtime.conn.db
        .select()
        .from(characters)
        .where(eq(characters.id, id))
        .get();
      if (!existing) {
        res.status(404).json({ error: 'Character not found' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'فایل تصویر ارسال نشده است.' });
        return;
      }
      const ext = ALLOWED_IMAGE_MIMES[req.file.mimetype];
      if (!ext) {
        res.status(400).json({ error: `فرمت تصویر پشتیبانی نمی‌شود: ${req.file.mimetype}` });
        return;
      }

      const brand = runtime.ctx.brandsRepo.getById(existing.brandId);
      const brandSlug = brand?.slug ?? existing.brandId;
      const key = `brands/${brandSlug}/characters/${existing.id}${ext}`;
      const meta = await runtime.ctx.storage.putBuffer(key, req.file.buffer);

      runtime.conn.db
        .update(characters)
        .set({ referenceImageKey: meta.storageKey, updatedAt: new Date() })
        .where(eq(characters.id, id))
        .run();

      // Best-effort: register uploaded photo once in Google Flow's Characters section if Flow is connected
      try {
        const provider = await runtime.flowMcpManager.getProvider();
        if (provider.ensureCharacter) {
          const look = [existing.description, existing.defaultOutfit ? `Wearing: ${existing.defaultOutfit}` : '']
            .filter(Boolean)
            .join('. ');
          await provider.ensureCharacter({
            name: existing.flowAssetTitle,
            image: runtime.ctx.storage.resolveKey(meta.storageKey),
            look: look || undefined,
          });
        }
      } catch {
        // Non-fatal: pipeline will ensure the character in Flow before generating scenes
      }

      const updated = runtime.conn.db
        .select()
        .from(characters)
        .where(eq(characters.id, id))
        .get();
      res.json({ character: updated, storageKey: meta.storageKey });
    })
  );

  // Create character ONCE in Google Flow's Characters section (free) and save its portrait preview
  router.post(
    '/characters/:id/generate-image',
    asyncRoute(async (req, res) => {
      const id = String(req.params.id ?? '');
      const existing = runtime.conn.db
        .select()
        .from(characters)
        .where(eq(characters.id, id))
        .get();
      if (!existing) {
        res.status(404).json({ error: 'Character not found' });
        return;
      }

      const brand = runtime.ctx.brandsRepo.getById(existing.brandId);
      const brandSlug = brand?.slug ?? existing.brandId;
      const stylePrompt = brand?.profile.media.videoStylePrompt ?? '';

      const portraitPrompt = [
        existing.description || existing.name,
        existing.defaultOutfit ? `Wearing: ${existing.defaultOutfit}` : '',
        stylePrompt ? `Visual style: ${stylePrompt}` : '',
      ]
        .filter(Boolean)
        .join('. ');

      const provider = await runtime.flowMcpManager.getProvider();
      let localFilePath: string | undefined;

      if (provider.ensureCharacter) {
        const ensured = await provider.ensureCharacter({
          name: existing.flowAssetTitle,
          describe: portraitPrompt,
          aspectRatio: '3:4',
        });
        localFilePath = ensured.localFilePath;
      } else {
        const genRes = await provider.generateShot({
          project: `${brandSlug}-characters`,
          shot: {
            shotKey: `char-${existing.flowAssetTitle}`,
            type: 'image',
            prompt: portraitPrompt,
            aspectRatio: '9:16',
          },
          resolvedPrompt: portraitPrompt,
          maxCredits: 0,
        });
        localFilePath = genRes.localFilePath;
        if (!localFilePath && genRes.externalJobId) {
          const waited = await provider.waitJob(genRes.externalJobId);
          localFilePath = waited.localFilePath;
          if (!localFilePath) {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'char-img-'));
            localFilePath = await provider.downloadJob(genRes.externalJobId, tmpDir);
          }
        }
      }

      let storageKey = existing.referenceImageKey ?? '';
      if (localFilePath && fs.existsSync(localFilePath)) {
        const ext = path.extname(localFilePath).toLowerCase() || '.png';
        const buf = fs.readFileSync(localFilePath);
        const key = `brands/${brandSlug}/characters/${existing.id}${ext}`;
        const meta = await runtime.ctx.storage.putBuffer(key, buf);
        storageKey = meta.storageKey;

        runtime.conn.db
          .update(characters)
          .set({ referenceImageKey: meta.storageKey, updatedAt: new Date() })
          .where(eq(characters.id, id))
          .run();
      }

      const updated = runtime.conn.db
        .select()
        .from(characters)
        .where(eq(characters.id, id))
        .get();
      res.json({ character: updated, storageKey });
    })
  );

  // Update a character
  router.patch('/characters/:id', (req, res, next) => {
    try {
      const id = String(req.params.id ?? '');
      const existing = runtime.conn.db
        .select()
        .from(characters)
        .where(eq(characters.id, id))
        .get();
      if (!existing) {
        res.status(404).json({ error: 'Character not found' });
        return;
      }

      const input = UpdateCharacterInputSchema.parse(req.body);
      const nextScope = input.scope ?? (existing.scope as 'brand' | 'episode');
      const nextEpisodeId =
        nextScope === 'brand'
          ? null
          : input.episodeId !== undefined
            ? input.episodeId
            : existing.episodeId;

      if (nextScope === 'episode' && !nextEpisodeId) {
        res.status(400).json({ error: 'episodeId is required when scope is episode' });
        return;
      }

      const updated = {
        name: input.name !== undefined ? input.name.trim() : existing.name,
        flowAssetTitle:
          input.flowAssetTitle !== undefined
            ? input.flowAssetTitle.trim()
            : existing.flowAssetTitle,
        description:
          input.description !== undefined ? input.description.trim() : existing.description,
        defaultOutfit:
          input.defaultOutfit !== undefined ? input.defaultOutfit.trim() : existing.defaultOutfit,
        scope: nextScope,
        episodeId: nextEpisodeId,
        referenceImageKey:
          input.referenceImageKey !== undefined
            ? input.referenceImageKey
            : existing.referenceImageKey,
        updatedAt: new Date(),
      };

      runtime.conn.db.update(characters).set(updated).where(eq(characters.id, id)).run();
      const row = runtime.conn.db.select().from(characters).where(eq(characters.id, id)).get();
      res.json({ character: row });
    } catch (err) {
      next(err);
    }
  });

  // Delete a character
  router.delete('/characters/:id', (req, res) => {
    const id = String(req.params.id ?? '');
    const existing = runtime.conn.db
      .select()
      .from(characters)
      .where(eq(characters.id, id))
      .get();
    if (!existing) {
      res.status(404).json({ error: 'Character not found' });
      return;
    }

    runtime.conn.db.delete(characters).where(eq(characters.id, id)).run();
    res.json({ ok: true, id });
  });

  return router;
}
