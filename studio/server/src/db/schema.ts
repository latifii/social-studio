import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const brands = sqliteTable(
  'brands',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    handle: text('handle').notNull(),
    activeVersionId: text('active_version_id'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [uniqueIndex('brands_slug_uq').on(t.slug)]
);

export const brandVersions = sqliteTable(
  'brand_versions',
  {
    id: text('id').primaryKey(),
    brandId: text('brand_id')
      .notNull()
      .references(() => brands.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    profileJson: text('profile_json').notNull(),
    sourceJson: text('source_json').notNull(),
    presetHash: text('preset_hash'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [uniqueIndex('brand_versions_brand_ver_uq').on(t.brandId, t.versionNumber)]
);

export const episodes = sqliteTable(
  'episodes',
  {
    id: text('id').primaryKey(),
    brandId: text('brand_id')
      .notNull()
      .references(() => brands.id, { onDelete: 'cascade' }),
    brandVersionId: text('brand_version_id')
      .notNull()
      .references(() => brandVersions.id),
    slug: text('slug').notNull(),
    episodeNumber: integer('episode_number').notNull(),
    title: text('title').notNull(),
    formatId: text('format_id').notNull(),
    scriptJson: text('script_json'),
    scriptHash: text('script_hash'),
    scriptApproved: integer('script_approved', { mode: 'boolean' }).notNull().default(false),
    scriptApprovedAt: integer('script_approved_at', { mode: 'timestamp_ms' }),
    shotsJson: text('shots_json'),
    coverPropsJson: text('cover_props_json'),
    caption: text('caption'),
    hashtagsJson: text('hashtags_json'),
    plannedDate: text('planned_date'),
    publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
    postUrl: text('post_url'),
    manualMetricsJson: text('manual_metrics_json'),
    briefJson: text('brief_json'),
    visualMixJson: text('visual_mix_json'),
    audioConfigJson: text('audio_config_json'),
    audioApproved: integer('audio_approved', { mode: 'boolean' }).notNull().default(false),
    audioApprovedAt: integer('audio_approved_at', { mode: 'timestamp_ms' }),
    pipelineStateJson: text('pipeline_state_json'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    uniqueIndex('episodes_brand_slug_uq').on(t.brandId, t.slug),
    uniqueIndex('episodes_brand_num_uq').on(t.brandId, t.episodeNumber),
  ]
);

export const episodeSteps = sqliteTable(
  'episode_steps',
  {
    id: text('id').primaryKey(),
    episodeId: text('episode_id')
      .notNull()
      .references(() => episodes.id, { onDelete: 'cascade' }),
    step: text('step').notNull(), // script | audio | timestamps | assets | cover | video | package
    status: text('status').notNull(), // pending | running | done | failed | stale
    inputHash: text('input_hash'),
    error: text('error'),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [uniqueIndex('episode_steps_ep_step_uq').on(t.episodeId, t.step)]
);

export const artifacts = sqliteTable(
  'artifacts',
  {
    id: text('id').primaryKey(),
    episodeId: text('episode_id')
      .notNull()
      .references(() => episodes.id, { onDelete: 'cascade' }),
    step: text('step').notNull(),
    shotKey: text('shot_key'),
    storageKey: text('storage_key').notNull(),
    sha256: text('sha256').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    durationMs: integer('duration_ms'),
    inputHash: text('input_hash'),
    isCurrent: integer('is_current', { mode: 'boolean' }).notNull().default(true),
    jobId: text('job_id'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('artifacts_ep_step_current_idx').on(t.episodeId, t.step, t.isCurrent)]
);

export const jobs = sqliteTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    episodeId: text('episode_id')
      .notNull()
      .references(() => episodes.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // tts | align | media_gen | render_cover | render_video | package
    status: text('status').notNull(), // queued | running | done | failed | needs_review | cancelled
    priority: integer('priority').notNull().default(0),
    progressPct: integer('progress_pct').notNull().default(0),
    inputHash: text('input_hash'),
    payloadJson: text('payload_json'),
    attempts: integer('attempts').notNull().default(0),
    provider: text('provider'),
    accountLabel: text('account_label'),
    externalJobId: text('external_job_id'),
    error: text('error'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }),
    finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('jobs_status_type_idx').on(t.status, t.type)]
);

export const costLedger = sqliteTable('cost_ledger', {
  id: text('id').primaryKey(),
  brandId: text('brand_id')
    .notNull()
    .references(() => brands.id, { onDelete: 'cascade' }),
  episodeId: text('episode_id')
    .notNull()
    .references(() => episodes.id, { onDelete: 'cascade' }),
  jobId: text('job_id').references(() => jobs.id, { onDelete: 'set null' }),
  provider: text('provider').notNull(),
  accountLabel: text('account_label'),
  unitType: text('unit_type').notNull(),
  units: real('units').notNull(),
  estimatedCostUsd: real('estimated_cost_usd'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
});

export const characters = sqliteTable(
  'characters',
  {
    id: text('id').primaryKey(),
    brandId: text('brand_id')
      .notNull()
      .references(() => brands.id, { onDelete: 'cascade' }),
    episodeId: text('episode_id').references(() => episodes.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull().default('brand'), // 'brand' | 'episode'
    source: text('source').notNull().default('manual'), // 'manual' | 'ai'
    name: text('name').notNull(),
    flowAssetTitle: text('flow_asset_title').notNull(),
    description: text('description').notNull().default(''),
    defaultOutfit: text('default_outfit').notNull().default(''),
    referenceImageKey: text('reference_image_key'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    index('characters_brand_idx').on(t.brandId),
    index('characters_episode_idx').on(t.episodeId),
  ]
);
