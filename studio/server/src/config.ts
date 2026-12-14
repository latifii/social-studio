import path from 'node:path';
import fs from 'node:fs';

export interface StudioPaths {
  repoRoot: string;
  dataDir: string;
  dbPath: string;
  presetsDir: string;
  remotionDir: string;
}

export function loadEnvFile(repoRoot: string): void {
  if (process.env.VITEST) return;
  const envPath = path.join(repoRoot, '.env');
  if (!fs.existsSync(envPath)) return;

  const raw = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;

    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

export function resolveStudioPaths(overrides?: Partial<StudioPaths>): StudioPaths {
  const repoRoot =
    overrides?.repoRoot ?? path.resolve(import.meta.dirname, '../../..');
  const dataDir =
    overrides?.dataDir ??
    path.resolve(repoRoot, process.env.DATA_DIR || 'data');
  const dbPath = overrides?.dbPath ?? path.join(dataDir, 'studio.db');
  const presetsDir = overrides?.presetsDir ?? path.join(repoRoot, 'presets');
  const remotionDir = overrides?.remotionDir ?? path.join(repoRoot, 'remotion');

  return { repoRoot, dataDir, dbPath, presetsDir, remotionDir };
}

export function createPresetLoader(presetsDir: string) {
  return (presetName: string): Record<string, unknown> => {
    const clean = presetName.replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(presetsDir, `${clean}.json`);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Preset "${presetName}" not found at ${filePath}`);
    }
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  };
}
