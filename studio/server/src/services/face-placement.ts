import type { StudioContext } from '../queue/job-queue.js';
import type { ArtifactRow } from '../repositories/artifacts.repo.js';
import type { FaceScan, Script } from '@studio/schema';
import { scanFaces } from '../media/face-detector.js';

// Keep decoding and WASM inference off the detail request's critical path.
// One scan at a time bounds memory even when previews and jobs overlap.
let tail = Promise.resolve();
const pending = new Map<string, Promise<FaceScan>>();
const failures = new Map<string, number>();

export async function faceScans(ctx: StudioContext, episodeId: string, script: Script,
  assets: ArtifactRow[], waitForRender: boolean) {
  const scans: Record<string, FaceScan> = {};
  const tasks: Promise<void>[] = [];
  const keys = new Set(script.scenes.filter(s => s.kind === 'clip' || s.kind === 'still').map(s => s.shotKey));
  for (const asset of assets) {
    const shot = asset.shotKey;
    if (!shot || asset.step !== 'assets' || !keys.has(shot)) continue;
    const key = 'faces:' + episodeId + ':v1:' + asset.sha256;
    const cached = ctx.settingsRepo.get<FaceScan | null>(key, null);
    if (cached) {
      scans[shot] = cached;
      continue;
    }
    if (!waitForRender && (failures.get(key) ?? 0) > Date.now()) {
      scans[shot] = { status: 'failed', bands: [] };
      continue;
    }
    let task = pending.get(key);
    if (!task) {
      task = tail.then(async (): Promise<FaceScan> => {
        try {
          const bands = await scanFaces(ctx.storage.resolveKey(asset.storageKey), asset.durationMs);
          const scan: FaceScan = { status: 'done', bands };
          if (ctx.episodesRepo.getById(episodeId)) ctx.settingsRepo.set(key, scan);
          failures.delete(key);
          return scan;
        } catch (error) {
          console.warn('Face scan failed for', shot, error);
          failures.set(key, Date.now() + 60000);
          return { status: 'failed', bands: [] };
        } finally {
          pending.delete(key);
        }
      });
      pending.set(key, task);
      tail = task.then(() => {});
    }
    scans[shot] = { status: 'pending', bands: [] };
    tasks.push(task.then(result => { scans[shot] = result; }));
  }
  if (waitForRender) await Promise.all(tasks);
  else if (tasks.length) {
    const notification = episodeId + ':' + assets.map(a => a.id).join(',');
    if (!notifications.has(notification)) {
      notifications.add(notification);
      void Promise.all(tasks).then(() => {
        notifications.delete(notification);
        ctx.eventBus?.emit({ type: 'episode:updated', episodeId, step: 'faces' });
      });
    }
  }
  return scans;
}

const notifications = new Set<string>();
