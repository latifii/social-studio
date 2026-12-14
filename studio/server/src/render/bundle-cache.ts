import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';

function walkSortedFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const out: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSortedFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

export function computeRemotionBundleSourceHash(remotionDir: string, schemaDir?: string): string {
  const hash = crypto.createHash('sha256');
  const targets = [
    path.join(remotionDir, 'package.json'),
    path.join(remotionDir, 'remotion.config.ts'),
    ...walkSortedFiles(path.join(remotionDir, 'src')),
    ...walkSortedFiles(path.join(remotionDir, 'public', 'fonts')),
  ];
  if (schemaDir && fs.existsSync(schemaDir)) {
    targets.push(...walkSortedFiles(path.join(schemaDir, 'src')));
  }

  for (const file of targets) {
    if (!fs.existsSync(file)) continue;
    hash.update(path.relative(remotionDir, file).replace(/\\/g, '/'));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex').slice(0, 20);
}

export function computeCoverTemplateHash(remotionDir: string): string {
  const hash = crypto.createHash('sha256');
  const files = [
    ...walkSortedFiles(path.join(remotionDir, 'src', 'cover-system')),
    ...walkSortedFiles(path.join(remotionDir, 'src', 'shared')),
  ];
  for (const file of files) {
    hash.update(path.relative(remotionDir, file).replace(/\\/g, '/'));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex').slice(0, 20);
}

export function computeFontsHash(remotionDir: string): string {
  const hash = crypto.createHash('sha256');
  const files = walkSortedFiles(path.join(remotionDir, 'public', 'fonts'));
  for (const file of files) {
    hash.update(path.basename(file));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex').slice(0, 20);
}

export async function getOrBuildRemotionBundle(params: {
  remotionDir: string;
  cacheDir: string;
  schemaDir?: string;
}): Promise<{ serveUrl: string; bundleHash: string }> {
  const { remotionDir, cacheDir, schemaDir } = params;
  const bundleHash = computeRemotionBundleSourceHash(remotionDir, schemaDir);
  const outDir = path.join(cacheDir, `remotion-bundle-${bundleHash}`);
  const marker = path.join(outDir, 'index.html');

  if (fs.existsSync(marker)) {
    return { serveUrl: outDir, bundleHash };
  }

  const tmpDir = `${outDir}.tmp-${Date.now()}`;
  fs.mkdirSync(path.dirname(outDir), { recursive: true });
  try {
    await bundle({
      entryPoint: path.join(remotionDir, 'src', 'index.ts'),
      outDir: tmpDir,
      publicDir: path.join(remotionDir, 'public'),
    });
    // Atomic swap if another process didn't already finish it
    if (!fs.existsSync(marker)) {
      fs.renameSync(tmpDir, outDir);
    } else {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } catch (err) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw err;
  }

  return { serveUrl: outDir, bundleHash };
}
