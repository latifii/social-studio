import { Router } from 'express';
import { StudioRuntime } from '../runtime.js';
import { RuntimeSession } from '../security.js';

export function createEventsRouter(runtime: StudioRuntime, session: RuntimeSession): Router {
  const router = Router();

  router.get('/session', (_req, res) => {
    res.json({ mediaNonce: session.mediaNonce });
  });

  router.get('/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent('connected', { ok: true, ts: Date.now() });

    const unsubscribe = runtime.eventBus.subscribe((ev) => {
      writeEvent(ev.type, ev);
    });

    const heartbeat = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 20_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  });

  return router;
}
