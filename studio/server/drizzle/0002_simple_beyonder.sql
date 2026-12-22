CREATE TABLE `characters` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL,
	`episode_id` text,
	`scope` text DEFAULT 'brand' NOT NULL,
	`name` text NOT NULL,
	`flow_asset_title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`default_outfit` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `characters_brand_idx` ON `characters` (`brand_id`);--> statement-breakpoint
CREATE INDEX `characters_episode_idx` ON `characters` (`episode_id`);