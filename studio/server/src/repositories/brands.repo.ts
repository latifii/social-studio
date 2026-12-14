import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import {
  BrandProfile,
  BrandProfileSchema,
  BrandProfileSource,
  BrandProfileSourceSchema,
  PresetLoader,
  renderBrandMarkdown,
  resolveBrandProfile,
} from '@studio/schema';
import { StorageAdapter } from '@studio/providers';
import { StudioDb } from '../db/client.js';
import { brandVersions, brands } from '../db/schema.js';

export interface BrandWithProfile {
  id: string;
  slug: string;
  name: string;
  handle: string;
  activeVersionId: string;
  versionNumber: number;
  profile: BrandProfile;
  presetHash: string | null;
  createdAt: Date;
}

export class BrandsRepository {
  constructor(
    private readonly db: StudioDb,
    private readonly storage: StorageAdapter,
    private readonly loadPreset: PresetLoader
  ) {}

  public async seedOrUpdateBrand(sourceRaw: unknown): Promise<BrandWithProfile> {
    const source: BrandProfileSource = BrandProfileSourceSchema.parse(sourceRaw);
    const { resolved, presetHash } = resolveBrandProfile(source, this.loadPreset);
    const now = new Date();

    const existing = this.db
      .select()
      .from(brands)
      .where(eq(brands.slug, resolved.slug))
      .get();

    let brandId: string;
    let nextVersionNumber = 1;

    if (!existing) {
      brandId = crypto.randomUUID();
      this.db
        .insert(brands)
        .values({
          id: brandId,
          slug: resolved.slug,
          name: resolved.identity.name,
          handle: resolved.identity.handle,
          activeVersionId: null,
          createdAt: now,
        })
        .run();
    } else {
      brandId = existing.id;
      const latest = this.db
        .select()
        .from(brandVersions)
        .where(eq(brandVersions.brandId, brandId))
        .orderBy(desc(brandVersions.versionNumber))
        .get();
      nextVersionNumber = (latest?.versionNumber ?? 0) + 1;
      this.db
        .update(brands)
        .set({
          name: resolved.identity.name,
          handle: resolved.identity.handle,
        })
        .where(eq(brands.id, brandId))
        .run();
    }

    const versionId = crypto.randomUUID();
    this.db
      .insert(brandVersions)
      .values({
        id: versionId,
        brandId,
        versionNumber: nextVersionNumber,
        profileJson: JSON.stringify(resolved),
        sourceJson: JSON.stringify(source),
        presetHash,
        createdAt: now,
      })
      .run();

    this.db
      .update(brands)
      .set({ activeVersionId: versionId })
      .where(eq(brands.id, brandId))
      .run();

    // Sync read-only brand.md
    await this.storage.putText(
      `brands/${resolved.slug}/brand.md`,
      renderBrandMarkdown(resolved, nextVersionNumber)
    );

    return {
      id: brandId,
      slug: resolved.slug,
      name: resolved.identity.name,
      handle: resolved.identity.handle,
      activeVersionId: versionId,
      versionNumber: nextVersionNumber,
      profile: resolved,
      presetHash,
      createdAt: existing?.createdAt ?? now,
    };
  }

  public getBySlug(slug: string): BrandWithProfile | null {
    const brand = this.db.select().from(brands).where(eq(brands.slug, slug)).get();
    if (!brand || !brand.activeVersionId) return null;
    return this.getByIdAndVersion(brand.id, brand.activeVersionId);
  }

  public getById(brandId: string): BrandWithProfile | null {
    const brand = this.db.select().from(brands).where(eq(brands.id, brandId)).get();
    if (!brand || !brand.activeVersionId) return null;
    return this.getByIdAndVersion(brand.id, brand.activeVersionId);
  }

  public getByIdAndVersion(brandId: string, versionId: string): BrandWithProfile | null {
    const brand = this.db.select().from(brands).where(eq(brands.id, brandId)).get();
    if (!brand) return null;
    const version = this.db
      .select()
      .from(brandVersions)
      .where(eq(brandVersions.id, versionId))
      .get();
    if (!version) return null;

    return {
      id: brand.id,
      slug: brand.slug,
      name: brand.name,
      handle: brand.handle,
      activeVersionId: version.id,
      versionNumber: version.versionNumber,
      profile: BrandProfileSchema.parse(JSON.parse(version.profileJson)),
      presetHash: version.presetHash,
      createdAt: brand.createdAt,
    };
  }

  public listAll(): Array<{ id: string; slug: string; name: string; handle: string }> {
    return this.db
      .select({
        id: brands.id,
        slug: brands.slug,
        name: brands.name,
        handle: brands.handle,
      })
      .from(brands)
      .all();
  }

  public listVersions(brandId: string) {
    return this.db
      .select({
        id: brandVersions.id,
        versionNumber: brandVersions.versionNumber,
        presetHash: brandVersions.presetHash,
        createdAt: brandVersions.createdAt,
      })
      .from(brandVersions)
      .where(eq(brandVersions.brandId, brandId))
      .orderBy(desc(brandVersions.versionNumber))
      .all();
  }
}
