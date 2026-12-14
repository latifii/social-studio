CREATE TABLE `artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`episode_id` text NOT NULL,
	`step` text NOT NULL,
	`shot_key` text,
	`storage_key` text NOT NULL,
	`sha256` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`duration_ms` integer,
	`input_hash` text,
	`is_current` integer DEFAULT true NOT NULL,
	`job_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `artifacts_ep_step_current_idx` ON `artifacts` (`episode_id`,`step`,`is_current`);--> statement-breakpoint
CREATE TABLE `brand_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL,
	`version_number` integer NOT NULL,
	`profile_json` text NOT NULL,
	`source_json` text NOT NULL,
	`preset_hash` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brand_versions_brand_ver_uq` ON `brand_versions` (`brand_id`,`version_number`);--> statement-breakpoint
CREATE TABLE `brands` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`handle` text NOT NULL,
	`active_version_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brands_slug_uq` ON `brands` (`slug`);--> statement-breakpoint
CREATE TABLE `cost_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL,
	`episode_id` text NOT NULL,
	`job_id` text,
	`provider` text NOT NULL,
	`account_label` text,
	`unit_type` text NOT NULL,
	`units` real NOT NULL,
	`estimated_cost_usd` real,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `episode_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`episode_id` text NOT NULL,
	`step` text NOT NULL,
	`status` text NOT NULL,
	`input_hash` text,
	`error` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `episode_steps_ep_step_uq` ON `episode_steps` (`episode_id`,`step`);--> statement-breakpoint
CREATE TABLE `episodes` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL,
	`brand_version_id` text NOT NULL,
	`slug` text NOT NULL,
	`episode_number` integer NOT NULL,
	`title` text NOT NULL,
	`format_id` text NOT NULL,
	`script_json` text,
	`script_hash` text,
	`script_approved` integer DEFAULT false NOT NULL,
	`script_approved_at` integer,
	`shots_json` text,
	`cover_props_json` text,
	`caption` text,
	`hashtags_json` text,
	`planned_date` text,
	`published_at` integer,
	`post_url` text,
	`manual_metrics_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`brand_version_id`) REFERENCES `brand_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `episodes_brand_slug_uq` ON `episodes` (`brand_id`,`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `episodes_brand_num_uq` ON `episodes` (`brand_id`,`episode_number`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`episode_id` text NOT NULL,
	`type` text NOT NULL,
	`status` text NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	`progress_pct` integer DEFAULT 0 NOT NULL,
	`input_hash` text,
	`payload_json` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`provider` text,
	`account_label` text,
	`external_job_id` text,
	`error` text,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jobs_status_type_idx` ON `jobs` (`status`,`type`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL
);
