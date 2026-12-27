import { eq, like } from 'drizzle-orm';
import { StudioDb } from '../db/client.js';
import { settings } from '../db/schema.js';

export class SettingsRepository {
  constructor(private readonly db: StudioDb) {}

  public get<T>(key: string, fallback: T): T {
    const row = this.db.select().from(settings).where(eq(settings.key, key)).get();
    if (!row) return fallback;
    return JSON.parse(row.valueJson) as T;
  }

  public set(key: string, value: unknown): void {
    this.db
      .insert(settings)
      .values({ key, valueJson: JSON.stringify(value) })
      .onConflictDoUpdate({
        target: settings.key,
        set: { valueJson: JSON.stringify(value) },
      })
      .run();
  }

  public delete(key: string): void {
    this.db.delete(settings).where(eq(settings.key, key)).run();
  }

  public deleteByPrefix(prefix: string): void {
    this.db.delete(settings).where(like(settings.key, `${prefix}%`)).run();
  }
}
