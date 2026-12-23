import type { LayoutAudit } from '@studio/schema';
import { ChildProcess, fork } from 'node:child_process';
import path from 'node:path';
import type { RenderWorkerRequest, RenderWorkerResponse } from './worker.js';

export interface RenderResult {
  outputPath: string;
  bundleHash: string;
  sizeBytes: number;
  sha256: string;
  durationMs: number | null;
  layout: LayoutAudit;
}

export interface RunningRenderHandle {
  promise: Promise<RenderResult>;
  cancel: () => void;
}

export function spawnRenderWorker(
  request: Exclude<RenderWorkerRequest, { type: 'cancel' }>,
  onProgress?: (pct: number) => void
): RunningRenderHandle {
  const workerPath = path.resolve(import.meta.dirname, 'worker.ts');

  let child: ChildProcess | null = null;

  const promise = new Promise<RenderResult>((resolve, reject) => {
    child = fork(workerPath, [], {
      execArgv: ['--import', 'tsx'],
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    });

    let stderrBuf = '';
    child.stderr?.on('data', (chunk) => {
      stderrBuf += String(chunk);
    });

    let settled = false;

    child.on('message', (msg: RenderWorkerResponse) => {
      if (msg.type === 'progress') {
        onProgress?.(msg.progressPct);
      } else if (msg.type === 'done') {
        settled = true;
        resolve({
          outputPath: msg.outputPath,
          bundleHash: msg.bundleHash,
          sizeBytes: msg.sizeBytes,
          sha256: msg.sha256,
          durationMs: msg.durationMs,
          layout: msg.layout,
        });
      } else if (msg.type === 'error') {
        settled = true;
        reject(new Error(msg.error));
      }
    });

    child.on('exit', (code, signal) => {
      if (!settled) {
        reject(
          new Error(
            `Render worker exited unexpectedly (code=${code}, signal=${signal})${stderrBuf ? `\n${stderrBuf}` : ''}`
          )
        );
      }
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    child.send(request);
  });

  return {
    promise,
    cancel: () => {
      if (child && !child.killed) {
        child.send({ type: 'cancel' } satisfies RenderWorkerRequest);
      }
    },
  };
}
