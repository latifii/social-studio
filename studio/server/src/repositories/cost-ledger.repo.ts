import crypto from 'node:crypto';
import { and, desc, eq, gte } from 'drizzle-orm';
import { StudioDb } from '../db/client.js';
import { brands, costLedger, episodes } from '../db/schema.js';

export class CostLedgerRepository {
  constructor(private readonly db: StudioDb) {}

  public flowCosts(episodeId: string) {
    return this.db.select({ jobId: costLedger.jobId, units: costLedger.units }).from(costLedger)
      .where(and(eq(costLedger.episodeId, episodeId), eq(costLedger.unitType, 'flow_credits'))).all();
  }

  public recordFlow(params: { brandId: string; episodeId: string; jobId: string;
    provider: string; accountLabel: string; units: number }) {
    const prior = this.db.select().from(costLedger).where(and(eq(costLedger.jobId, params.jobId),
      eq(costLedger.unitType, 'flow_credits'))).get();
    if (prior) {
      this.db.update(costLedger).set({ units: params.units }).where(eq(costLedger.id, prior.id)).run();
    } else {
      this.record({ ...params, unitType: 'flow_credits' });
    }
  }

  public record(params: {
    brandId: string;
    episodeId: string;
    jobId?: string | null;
    provider: string;
    accountLabel?: string | null;
    unitType: string;
    units: number;
    estimatedCostUsd?: number | null;
  }) {
    const id = crypto.randomUUID();
    this.db
      .insert(costLedger)
      .values({
        id,
        brandId: params.brandId,
        episodeId: params.episodeId,
        jobId: params.jobId ?? null,
        provider: params.provider,
        accountLabel: params.accountLabel ?? null,
        unitType: params.unitType,
        units: params.units,
        estimatedCostUsd: params.estimatedCostUsd ?? null,
        createdAt: new Date(),
      })
      .run();
    return this.db.select().from(costLedger).where(eq(costLedger.id, id)).get()!;
  }

  public getCostReport(filters: { brandSlug?: string; days?: number } = {}) {
    const conditions = [];
    if (filters.brandSlug) {
      const b = this.db.select().from(brands).where(eq(brands.slug, filters.brandSlug)).get();
      if (!b) {
        return {
          byBrand: [],
          byAccount: [],
          recent: [],
          totals: { flowCredits: 0, ttsChars: 0, entries: 0 },
        };
      }
      conditions.push(eq(costLedger.brandId, b.id));
    }
    if (filters.days && filters.days > 0) {
      const since = new Date(Date.now() - filters.days * 86400 * 1000);
      conditions.push(gte(costLedger.createdAt, since));
    }

    const whereExpr = conditions.length > 0 ? and(...conditions) : undefined;
    const rows = this.db
      .select({
        id: costLedger.id,
        brandId: costLedger.brandId,
        brandSlug: brands.slug,
        brandName: brands.name,
        episodeId: costLedger.episodeId,
        episodeTitle: episodes.title,
        episodeSlug: episodes.slug,
        provider: costLedger.provider,
        accountLabel: costLedger.accountLabel,
        unitType: costLedger.unitType,
        units: costLedger.units,
        estimatedCostUsd: costLedger.estimatedCostUsd,
        createdAt: costLedger.createdAt,
      })
      .from(costLedger)
      .innerJoin(brands, eq(costLedger.brandId, brands.id))
      .innerJoin(episodes, eq(costLedger.episodeId, episodes.id))
      .where(whereExpr)
      .orderBy(desc(costLedger.createdAt))
      .all();

    const byBrandMap = new Map<
      string,
      {
        brandSlug: string;
        brandName: string;
        flowCredits: number;
        ttsChars: number;
        entries: number;
      }
    >();
    const byAccountMap = new Map<
      string,
      { accountLabel: string; provider: string; flowCredits: number; entries: number }
    >();

    let totalFlowCredits = 0;
    let totalTtsChars = 0;

    for (const r of rows) {
      const bEntry = byBrandMap.get(r.brandSlug) ?? {
        brandSlug: r.brandSlug,
        brandName: r.brandName,
        flowCredits: 0,
        ttsChars: 0,
        entries: 0,
      };
      bEntry.entries++;
      if (r.unitType === 'flow_credits') {
        bEntry.flowCredits += r.units;
        totalFlowCredits += r.units;
      } else if (r.unitType === 'tts_chars') {
        bEntry.ttsChars += r.units;
        totalTtsChars += r.units;
      }
      byBrandMap.set(r.brandSlug, bEntry);

      if (r.unitType === 'flow_credits') {
        const acctKey = `${r.provider}:${r.accountLabel || 'unassigned'}`;
        const aEntry = byAccountMap.get(acctKey) ?? {
          accountLabel: r.accountLabel || 'unassigned',
          provider: r.provider,
          flowCredits: 0,
          entries: 0,
        };
        aEntry.flowCredits += r.units;
        aEntry.entries++;
        byAccountMap.set(acctKey, aEntry);
      }
    }

    return {
      byBrand: [...byBrandMap.values()],
      byAccount: [...byAccountMap.values()],
      recent: rows.slice(0, 100),
      totals: {
        flowCredits: totalFlowCredits,
        ttsChars: totalTtsChars,
        entries: rows.length,
      },
    };
  }
}
