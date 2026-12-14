import fs from 'node:fs';
import path from 'node:path';
import { probeAudioDurationMs } from '../packages/providers/src/index.js';
import { createStudioRuntime } from '../studio/server/src/runtime.js';
import { ALL_EPISODE_STEPS } from '../studio/server/src/repositories/steps.repo.js';

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.json': 'application/json',
};

async function main() {
  const rt = createStudioRuntime();
  try {
    const { repoRoot } = rt.paths;
    const { brandsRepo, episodesRepo, stepsRepo, artifactsRepo } = rt.ctx;
    const { storage } = rt.ctx;

    // 1. Seed @bugezehn
    const bugezehnSeed = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'brands-seed', 'bugezehn.json'), 'utf8')
    );
    const brand = await brandsRepo.seedOrUpdateBrand(bugezehnSeed);

    const ep01Dir = path.join(repoRoot, 'episodes', '01-decoy-effect');
    if (!fs.existsSync(ep01Dir)) {
      throw new Error(`Expected Ep01 directory at ${ep01Dir}`);
    }

    // Copy cover-art reference to brand references
    const coverRefSrc = path.join(ep01Dir, 'assets', 'cover-art.jpg');
    if (fs.existsSync(coverRefSrc)) {
      await storage.copyFromPath('brands/bugezehn/references/cover-ref.jpg', coverRefSrc);
    }

    // 2. Create or look up Episode 1 as legacy archive
    let ep = episodesRepo.getByBrandAndSlug(brand.id, '01-decoy-effect');
    if (!ep) {
      ep = episodesRepo.createEpisode({
        brandSlug: brand.slug,
        title: 'اثر طعمه (Decoy Effect)',
        slug: '01-decoy-effect',
        episodeNumber: 1,
        formatId: 'legacy',
      });
    }

    // Mark script approved and all steps done
    for (const step of ALL_EPISODE_STEPS) {
      stepsRepo.markStep(ep.id, step, 'done', 'legacy-ep01');
    }

    const epBase = `brands/${brand.slug}/episodes/${ep.slug}`;

    // 3. Copy canonical files & register in artifacts
    const canonicalEntries = [
      {
        src: path.join(ep01Dir, 'audio', 'narration-final-v2.wav'),
        key: `${epBase}/audio/narration-final-v2.wav`,
        step: 'audio',
        shotKey: null,
        register: false, // m4a is the primary audio artifact, wav is stored beside it
      },
      {
        src: path.join(ep01Dir, 'audio', 'narration-final-v2.m4a'),
        key: `${epBase}/audio/narration-final-v2.m4a`,
        step: 'audio',
        shotKey: null,
        register: true,
      },
      {
        src: path.join(ep01Dir, 'audio', 'timestamps-final.json'),
        key: `${epBase}/audio/timestamps-final.json`,
        step: 'timestamps',
        shotKey: null,
        register: true,
      },
      {
        src: path.join(ep01Dir, 'out', 'final.mp4'),
        key: `${epBase}/out/final.mp4`,
        step: 'video',
        shotKey: null,
        register: true,
      },
      {
        src: path.join(ep01Dir, 'out', 'cover.png'),
        key: `${epBase}/out/cover.png`,
        step: 'cover',
        shotKey: null,
        register: true,
      },
    ];

    const registered = [];
    for (const item of canonicalEntries) {
      if (!fs.existsSync(item.src)) {
        throw new Error(`Missing canonical Ep01 file: ${item.src}`);
      }
      const meta = await storage.copyFromPath(item.key, item.src);
      if (item.register) {
        const ext = path.extname(item.src).toLowerCase();
        const durationMs =
          item.step === 'audio' || item.step === 'video'
            ? await probeAudioDurationMs(storage.resolveKey(meta.storageKey))
            : null;
        const row = artifactsRepo.registerArtifact({
          episodeId: ep.id,
          step: item.step,
          shotKey: item.shotKey,
          storageKey: meta.storageKey,
          sha256: meta.sha256,
          mimeType: MIME_MAP[ext] ?? 'application/octet-stream',
          sizeBytes: meta.sizeBytes,
          durationMs,
          inputHash: 'legacy-ep01',
        });
        registered.push(row.storageKey);
      }
    }

    // Register all canonical assets/*
    const assetsDir = path.join(ep01Dir, 'assets');
    for (const file of fs.readdirSync(assetsDir).sort()) {
      const src = path.join(assetsDir, file);
      if (!fs.statSync(src).isFile()) continue;
      const shotKey = path.basename(file, path.extname(file)).replace(/[^a-zA-Z0-9_-]/g, '-');
      const key = `${epBase}/assets/${shotKey}/${file}`;
      const meta = await storage.copyFromPath(key, src);
      const ext = path.extname(file).toLowerCase();
      const row = artifactsRepo.registerArtifact({
        episodeId: ep.id,
        step: 'assets',
        shotKey,
        storageKey: meta.storageKey,
        sha256: meta.sha256,
        mimeType: MIME_MAP[ext] ?? 'application/octet-stream',
        sizeBytes: meta.sizeBytes,
        inputHash: 'legacy-ep01',
      });
      registered.push(row.storageKey);
    }

    // Copy script.md for reference
    const scriptMdSrc = path.join(ep01Dir, 'script.md');
    if (fs.existsSync(scriptMdSrc)) {
      await storage.copyFromPath(`${epBase}/script.md`, scriptMdSrc);
    }

    // 4. Archive non-canonical historical versions WITHOUT registering in artifacts
    const canonicalAudio = new Set(['narration-final-v2.wav', 'narration-final-v2.m4a', 'timestamps-final.json']);
    const canonicalOut = new Set(['final.mp4', 'cover.png']);
    const archived = [];

    for (const file of fs.readdirSync(path.join(ep01Dir, 'audio')).sort()) {
      if (canonicalAudio.has(file)) continue;
      const src = path.join(ep01Dir, 'audio', file);
      if (!fs.statSync(src).isFile()) continue;
      const key = `${epBase}/archive/audio-${file}`;
      await storage.copyFromPath(key, src);
      archived.push(key);
    }

    for (const file of fs.readdirSync(path.join(ep01Dir, 'out')).sort()) {
      if (canonicalOut.has(file)) continue;
      const src = path.join(ep01Dir, 'out', file);
      if (!fs.statSync(src).isFile()) continue;
      const key = `${epBase}/archive/out-${file}`;
      await storage.copyFromPath(key, src);
      archived.push(key);
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          brand: { id: brand.id, slug: brand.slug, version: brand.versionNumber },
          episode: { id: ep.id, slug: ep.slug, formatId: ep.formatId },
          registeredArtifactsCount: registered.length,
          archivedFilesCount: archived.length,
        },
        null,
        2
      )
    );
  } finally {
    rt.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
