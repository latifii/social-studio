import { EventEmitter } from 'node:events';

export type StudioEvent =
  | { type: 'job:updated'; job: unknown }
  | { type: 'episode:updated'; episodeId: string; step?: string }
  | { type: 'brand:updated'; brandSlug: string }
  | { type: 'flow:updated'; status: unknown }
  | { type: 'ai:updated'; status: unknown };

export class StudioEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  public emit(event: StudioEvent): void {
    this.emitter.emit('studio', event);
  }

  public subscribe(listener: (event: StudioEvent) => void): () => void {
    this.emitter.on('studio', listener);
    return () => {
      this.emitter.off('studio', listener);
    };
  }
}
