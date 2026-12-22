import { memory, memorySchema, recent } from '../services/brand-memory.js';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { StudioRuntime } from '../runtime.js';
import { asyncRoute, getParamString, sanitizeAsciiFilename } from './helpers.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const ALLOWED_REF_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function createBrandsRouter(runtime: StudioRuntime): Router {
  const router = Router();
  const { ctx, eventBus } = runtime;

  router.route('/brands/:slug/memory').get(asyncRoute((req, res) => {
    const brand = ctx.brandsRepo.getBySlug(getParamString(req.params.slug));
    if (!brand) return void res.status(404).json({ error: 'Brand not found' });
    res.json({ settings: memory(ctx, brand.id), recent: recent(ctx, brand.id).reverse() });
  })).put(asyncRoute((req, res) => {
    const brand = ctx.brandsRepo.getBySlug(getParamString(req.params.slug));
    if (!brand) return void res.status(404).json({ error: 'Brand not found' });
    const settings = memorySchema.parse(req.body);
    ctx.settingsRepo.set('memory:' + brand.id, settings);
    res.json({ settings });
  }));

  router.get(
    '/presets',
    asyncRoute((_req, res) => {
      if (!fs.existsSync(ctx.paths.presetsDir)) {
        res.json({ presets: [] });
        return;
      }
      const files = fs
        .readdirSync(ctx.paths.presetsDir)
        .filter((f) => f.endsWith('.json'))
        .sort();
      const presets = files.map((f) => ({
        name: f.replace(/\.json$/, ''),
        data: JSON.parse(fs.readFileSync(path.join(ctx.paths.presetsDir, f), 'utf8')),
      }));
      res.json({ presets });
    })
  );

  router.get(
    '/brands',
    asyncRoute((_req, res) => {
      const list = ctx.brandsRepo.listAll().map((b) => {
        const full = ctx.brandsRepo.getBySlug(b.slug);
        return {
          ...b,
          versionNumber: full?.versionNumber ?? 1,
          profile: full?.profile ?? null,
        };
      });
      res.json({ brands: list });
    })
  );

  router.get(
    '/brands/:slug',
    asyncRoute((req, res) => {
      const slug = getParamString(req.params.slug);
      const brand = ctx.brandsRepo.getBySlug(slug);
      if (!brand) {
        res.status(404).json({ error: `Brand "${slug}" not found` });
        return;
      }

      const versions = ctx.brandsRepo.listVersions(brand.id);
      const episodes = ctx.episodesRepo.listByBrand(brand.id).map((ep) => {
        const script = ctx.episodesRepo.parseScript(ep);
        return {
          id: ep.id,
          slug: ep.slug,
          episodeNumber: ep.episodeNumber,
          title: ep.title,
          formatId: ep.formatId,
          hook: script?.hook ?? null,
          scriptApproved: ep.scriptApproved,
          createdAt: ep.createdAt,
        };
      });

      const refDir = path.join(ctx.paths.dataDir, 'brands', brand.slug, 'references');
      const referenceFiles = fs.existsSync(refDir)
        ? fs
            .readdirSync(refDir)
            .filter((f) => fs.statSync(path.join(refDir, f)).isFile())
            .sort()
            .map((f) => `brands/${brand.slug}/references/${f}`)
        : [];

      res.json({
        brand,
        versions,
        previousEpisodes: episodes,
        referenceFiles,
      });
    })
  );

  router.post(
    '/brands',
    asyncRoute(async (req, res) => {
      const created = await ctx.brandsRepo.seedOrUpdateBrand(req.body);
      eventBus.emit({ type: 'brand:updated', brandSlug: created.slug });
      res.status(201).json({ brand: created });
    })
  );

  router.put(
    '/brands/:slug',
    asyncRoute(async (req, res) => {
      const slug = getParamString(req.params.slug);
      const existing = ctx.brandsRepo.getBySlug(slug);
      if (!existing) {
        res.status(404).json({ error: `Brand "${slug}" not found` });
        return;
      }
      const body = { ...(req.body as Record<string, unknown>), slug };
      const updated = await ctx.brandsRepo.seedOrUpdateBrand(body);
      eventBus.emit({ type: 'brand:updated', brandSlug: updated.slug });
      res.json({ brand: updated });
    })
  );

  router.post(
    '/brands/:slug/references',
    upload.single('file'),
    asyncRoute(async (req, res) => {
      const slug = getParamString(req.params.slug);
      const brand = ctx.brandsRepo.getBySlug(slug);
      if (!brand) {
        res.status(404).json({ error: `Brand "${slug}" not found` });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Missing multipart file' });
        return;
      }
      if (!ALLOWED_REF_MIMES.has(req.file.mimetype)) {
        res.status(400).json({ error: `Unsupported reference image MIME: ${req.file.mimetype}` });
        return;
      }

      const fileName = sanitizeAsciiFilename(req.file.originalname, '.png');
      const key = `brands/${brand.slug}/references/${fileName}`;
      const meta = await ctx.storage.putBuffer(key, req.file.buffer);

      const refs = new Set(brand.profile.media.referenceAssetKeys);
      refs.add(meta.storageKey);
      const updated = await ctx.brandsRepo.seedOrUpdateBrand({
        ...brand.profile,
        media: { ...brand.profile.media, referenceAssetKeys: [...refs] },
      });

      eventBus.emit({ type: 'brand:updated', brandSlug: brand.slug });
      res.status(201).json({ storageKey: meta.storageKey, brand: updated });
    })
  );

  router.delete(
    '/brands/:slug/references/:filename',
    asyncRoute(async (req, res) => {
      const slug = getParamString(req.params.slug);
      const filename = path.basename(getParamString(req.params.filename));
      const brand = ctx.brandsRepo.getBySlug(slug);
      if (!brand) {
        res.status(404).json({ error: `Brand "${slug}" not found` });
        return;
      }

      const key = `brands/${brand.slug}/references/${filename}`;
      await ctx.storage.delete(key);

      const refs = brand.profile.media.referenceAssetKeys.filter((k) => k !== key);
      const updated = await ctx.brandsRepo.seedOrUpdateBrand({
        ...brand.profile,
        media: { ...brand.profile.media, referenceAssetKeys: refs },
      });

      eventBus.emit({ type: 'brand:updated', brandSlug: brand.slug });
      res.json({ ok: true, brand: updated });
    })
  );

  return router;
}
