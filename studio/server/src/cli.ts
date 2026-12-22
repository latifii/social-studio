import { randomUUID } from 'node:crypto';
import { shotControl } from './services/storyboard.js';
import fs from 'node:fs';
import path from 'node:path';
import { probeAudioDurationMs } from '@studio/providers';
import { JobType } from './repositories/jobs.repo.js';
import { loadEnvFile, resolveStudioPaths } from './config.js';
import { createStudioRuntime } from './runtime.js';

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.json': 'application/json',
};

function resolveInputPath(inputPath: string, repoRoot: string): string {
  const fromCwd = path.resolve(inputPath);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromRoot = path.resolve(repoRoot, inputPath);
  if (fs.existsSync(fromRoot)) return fromRoot;
  return fromCwd;
}

function parseFlags(args: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

async function main() {
  loadEnvFile(resolveStudioPaths().repoRoot);
  const { positional, flags } = parseFlags(process.argv.slice(2));
  const cmd = positional[0];

  if (!cmd) {
    console.log(
      [
        'Studio CLI (Phase 1):',
        '  brand:seed <jsonPath>',
        '  brand:list',
        '  episode:create <brandSlug> <title> [--slug <slug>] [--format ExplainerReel]',
        '  episode:list <brandSlug>',
        '  script:set <episodeId> <scriptJsonPath>',
        '  approve <episodeId>',
        '  cover:set <episodeId> <coverPropsJsonPath>',
        '  asset:add <episodeId> --step <assets|cover|audio|timestamps> [--shot <shotKey>] --file <path>',
        '  run <tts|align|render_cover|render_video|package> <episodeId> [--force]',
        '  jobs [--episode <id>]',
        '  cancel <jobId>',
        '  gc [--older-than 30d]',
      ].join('\n')
    );
    return;
  }

  const runtime = createStudioRuntime();
  try {
    const { ctx, queue } = runtime;

    if (cmd === 'brand:seed') {
      const jsonPath = positional[1];
      if (!jsonPath) throw new Error('Usage: brand:seed <jsonPath>');
      const raw = JSON.parse(fs.readFileSync(resolveInputPath(jsonPath, ctx.paths.repoRoot), 'utf8'));
      const brand = await ctx.brandsRepo.seedOrUpdateBrand(raw);
      console.log(JSON.stringify({ id: brand.id, slug: brand.slug, version: brand.versionNumber }, null, 2));
      return;
    }

    if (cmd === 'brand:list') {
      console.log(JSON.stringify(ctx.brandsRepo.listAll(), null, 2));
      return;
    }

    if (cmd === 'episode:create') {
      const [, brandSlug, title] = positional;
      if (!brandSlug || !title) throw new Error('Usage: episode:create <brandSlug> <title>');
      const ep = ctx.episodesRepo.createEpisode({
        brandSlug,
        title,
        slug: typeof flags.slug === 'string' ? flags.slug : undefined,
        formatId: typeof flags.format === 'string' ? flags.format : undefined,
      });
      console.log(JSON.stringify({ id: ep.id, slug: ep.slug, episodeNumber: ep.episodeNumber }, null, 2));
      return;
    }

    if (cmd === 'episode:list') {
      const brandSlug = positional[1];
      if (!brandSlug) throw new Error('Usage: episode:list <brandSlug>');
      const brand = ctx.brandsRepo.getBySlug(brandSlug);
      if (!brand) throw new Error(`Brand "${brandSlug}" not found`);
      console.log(JSON.stringify(ctx.episodesRepo.listByBrand(brand.id), null, 2));
      return;
    }

    if (cmd === 'script:set') {
      const [, episodeId, scriptJsonPath] = positional;
      if (!episodeId || !scriptJsonPath) throw new Error('Usage: script:set <episodeId> <scriptJsonPath>');
      const raw = JSON.parse(fs.readFileSync(resolveInputPath(scriptJsonPath, ctx.paths.repoRoot), 'utf8'));
      const res = await ctx.episodesRepo.saveScript(episodeId, raw);
      console.log(
        JSON.stringify(
          {
            episodeId: res.episode.id,
            scriptHash: res.episode.scriptHash,
            scriptApproved: res.episode.scriptApproved,
            estimatedDurationSec: res.estimatedDurationSec,
            warnings: res.warnings,
          },
          null,
          2
        )
      );
      return;
    }

    if (cmd === 'approve') {
      const episodeId = positional[1];
      if (!episodeId) throw new Error('Usage: approve <episodeId>');
      const ep = ctx.episodesRepo.approveScript(episodeId);
      console.log(JSON.stringify({ episodeId: ep.id, scriptApproved: ep.scriptApproved }, null, 2));
      return;
    }

    if (cmd === 'cover:set') {
      const [, episodeId, coverPath] = positional;
      if (!episodeId || !coverPath) throw new Error('Usage: cover:set <episodeId> <coverPropsJsonPath>');
      const raw = JSON.parse(fs.readFileSync(resolveInputPath(coverPath, ctx.paths.repoRoot), 'utf8'));
      const saved = ctx.episodesRepo.saveCoverProps(episodeId, raw);
      console.log(JSON.stringify({ episodeId, cover: saved }, null, 2));
      return;
    }

    if (cmd === 'asset:add') {
      const episodeId = positional[1];
      const step = typeof flags.step === 'string' ? flags.step : '';
      const filePath = typeof flags.file === 'string' ? flags.file : '';
      const shotKey = typeof flags.shot === 'string' ? flags.shot : null;
      if (!episodeId || !step || !filePath) {
        throw new Error('Usage: asset:add <episodeId> --step <assets|cover|audio|timestamps> [--shot <shotKey>] --file <path>');
      }
      const ep = ctx.episodesRepo.getById(episodeId);
      if (!ep) throw new Error(`Episode "${episodeId}" not found`);
      const brand = ctx.brandsRepo.getById(ep.brandId);
      if (!brand) throw new Error('Brand not found');

      const absFile = resolveInputPath(filePath, ctx.paths.repoRoot);
      const ext = path.extname(absFile).toLowerCase();
      const baseName = path.basename(absFile).replace(/[^a-zA-Z0-9._-]/g, '-');
      const epBase = `brands/${brand.slug}/episodes/${ep.slug}`;

      let storageKey: string;
      if (step === 'assets') {
        if (!shotKey) throw new Error('--shot <shotKey> is required when --step assets');
        if (shotControl(ctx, episodeId, shotKey).locked) throw new Error('Shot locked');
        storageKey = `${epBase}/assets/${shotKey}/${randomUUID()}-${baseName}`;
      } else if (step === 'audio') {
        storageKey = `${epBase}/audio/${baseName}`;
      } else if (step === 'timestamps') {
        storageKey = `${epBase}/audio/${baseName}`;
      } else if (step === 'cover') {
        storageKey = `${epBase}/assets/cover/${baseName}`;
      } else {
        throw new Error(`Unsupported step "${step}"`);
      }

      const meta = await ctx.storage.copyFromPath(storageKey, absFile);
      let durationMs: number | null = null;
      if (step === 'audio') {
        durationMs = await probeAudioDurationMs(ctx.storage.resolveKey(storageKey));
      }

      const row = ctx.artifactsRepo.registerArtifact({
        episodeId: ep.id,
        step,
        shotKey,
        storageKey: meta.storageKey,
        sha256: meta.sha256,
        mimeType: MIME_MAP[ext] ?? 'application/octet-stream',
        sizeBytes: meta.sizeBytes,
        durationMs,
      });

      if (step === 'audio' || step === 'timestamps' || step === 'assets') {
        ctx.stepsRepo.markStep(ep.id, step, 'done', meta.sha256);
      }

      console.log(JSON.stringify(row, null, 2));
      return;
    }

    if (cmd === 'run') {
      const [, jobType, episodeId] = positional;
      if (!['tts', 'align', 'render_cover', 'render_video', 'package'].includes(jobType) || !episodeId) {
        throw new Error('Usage: run <tts|align|render_cover|render_video|package> <episodeId> [--force]');
      }
      const doneJob = await queue.runStandalone({
        episodeId,
        type: jobType as JobType,
        force: Boolean(flags.force),
      });
      const artifacts = ctx.artifactsRepo.listCurrentByEpisode(episodeId);
      console.log(JSON.stringify({ job: doneJob, currentArtifacts: artifacts }, null, 2));
      return;
    }

    if (cmd === 'jobs') {
      const episodeId = typeof flags.episode === 'string' ? flags.episode : undefined;
      console.log(JSON.stringify(ctx.jobsRepo.list(episodeId), null, 2));
      return;
    }

    if (cmd === 'cancel') {
      const jobId = positional[1];
      if (!jobId) throw new Error('Usage: cancel <jobId>');
      console.log(JSON.stringify(queue.cancelJob(jobId), null, 2));
      return;
    }

    if (cmd === 'gc') {
      const rawDays = typeof flags['older-than'] === 'string' ? flags['older-than'] : '30d';
      const days = Number(rawDays.replace(/d$/i, '')) || 30;
      const res = await ctx.artifactsRepo.gcNonCurrentOlderThan(days);
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    throw new Error(`Unknown CLI command "${cmd}"`);
  } finally {
    await runtime.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
