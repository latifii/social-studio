import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { makeCancelSignal, renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import type { DynamicCoverInputProps, VideoProps, LayoutAudit } from '@studio/schema';
import { startEphemeralAssetServer } from './asset-server.js';
import { getOrBuildRemotionBundle } from './bundle-cache.js';

export type RenderWorkerRequest =
  | {
      type: 'render_cover';
      remotionDir: string;
      schemaDir: string;
      cacheDir: string;
      dataDir: string;
      outputPath: string;
      inputProps: DynamicCoverInputProps;
    }
  | {
      type: 'render_video';
      remotionDir: string;
      schemaDir: string;
      cacheDir: string;
      dataDir: string;
      outputPath: string;
      inputProps: VideoProps;
    }
  | { type: 'cancel' };

export type RenderWorkerResponse =
  | { type: 'progress'; progressPct: number }
  | {
      type: 'done';
      outputPath: string;
      bundleHash: string;
      sizeBytes: number;
      sha256: string;
      durationMs: number | null;
      layout: LayoutAudit;
    }
  | { type: 'error'; error: string };

const { cancel, cancelSignal } = makeCancelSignal();

function send(msg: RenderWorkerResponse) {
  if (process.send) {
    process.send(msg);
  }
}

async function handleRender(req: Exclude<RenderWorkerRequest, { type: 'cancel' }>) {
  const layout: LayoutAudit = { frames: 0 };
  const onArtifact = ({ filename, content }: { filename: string; content: string | Uint8Array }) => {
    if (!filename.startsWith('layout-') || typeof content !== 'string') return;
    const match = /^(\d+):([a-zA-Z,]*)/.exec(content);
    if (!match) return;
    layout.frames++;
    for (const key of ['outsideMs', 'captionOutsideMs', 'collisionMs'] as const) {
      if (match[2].split(',').includes(key)) layout[key] = Math.min(layout[key] ?? Infinity, Number(match[1]));
    }
  };
  const assetServer = await startEphemeralAssetServer(req.dataDir);
  try {
    send({ type: 'progress', progressPct: 5 });
    const { serveUrl, bundleHash } = await getOrBuildRemotionBundle({
      remotionDir: req.remotionDir,
      schemaDir: req.schemaDir,
      cacheDir: req.cacheDir,
    });
    send({ type: 'progress', progressPct: 20 });

    await fs.promises.mkdir(path.dirname(req.outputPath), { recursive: true });

    if (req.type === 'render_cover') {
      const hydratedProps: DynamicCoverInputProps = {
        ...req.inputProps,
        cover: {
          ...req.inputProps.cover,
          rawImageKey: assetServer.toAssetUrl(req.inputProps.cover.rawImageKey),
        },
      };

      const composition = await selectComposition({
        serveUrl,
        id: 'DynamicCover',
        inputProps: hydratedProps as unknown as Record<string, unknown>,
      });

      await renderStill({
        onArtifact,
        composition,
        serveUrl,
        output: req.outputPath,
        inputProps: hydratedProps as unknown as Record<string, unknown>,
        imageFormat: 'png',
        cancelSignal,
      });

      const buf = await fs.promises.readFile(req.outputPath);
      send({
        type: 'done',
        outputPath: req.outputPath,
        bundleHash,
        sizeBytes: buf.length,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        durationMs: null,
        layout,
      });
      return;
    }

    // render_video
    const hydratedVideoProps: VideoProps = {
      ...req.inputProps,
      audio: {
        ...req.inputProps.audio,
        narrationKey: assetServer.toAssetUrl(req.inputProps.audio.narrationKey),
        musicKey: req.inputProps.audio.musicKey
          ? assetServer.toAssetUrl(req.inputProps.audio.musicKey)
          : undefined,
        sfx: req.inputProps.audio.sfx?.map((fx) => ({
          ...fx,
          key: assetServer.toAssetUrl(fx.key),
        })),
      },
      scenes: req.inputProps.scenes.map((sc) => ({
        ...sc,
        assetKey: sc.assetKey ? assetServer.toAssetUrl(sc.assetKey) : undefined,
      })),
    };

    const composition = await selectComposition({
      serveUrl,
      id: hydratedVideoProps.format,
      inputProps: hydratedVideoProps as unknown as Record<string, unknown>,
    });

    await renderMedia({
      onArtifact,
      composition,
      serveUrl,
      codec: 'h264',
      outputLocation: req.outputPath,
      inputProps: hydratedVideoProps as unknown as Record<string, unknown>,
      cancelSignal,
      onProgress: ({ progress }) => {
        send({ type: 'progress', progressPct: 20 + Math.round(progress * 79) });
      },
    });

    const buf = await fs.promises.readFile(req.outputPath);
    send({
      type: 'done',
      outputPath: req.outputPath,
      bundleHash,
      sizeBytes: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      durationMs: hydratedVideoProps.durationMs,
      layout,
    });
  } finally {
    await assetServer.close();
  }
}

process.on('message', (msg: RenderWorkerRequest) => {
  if (msg.type === 'cancel') {
    cancel();
    return;
  }

  handleRender(msg)
    .then(() => {
      process.exit(0);
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.stack || err.message : String(err);
      send({ type: 'error', error: message });
      process.exit(1);
    });
});
