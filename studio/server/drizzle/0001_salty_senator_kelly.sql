ALTER TABLE `episodes` ADD `brief_json` text;--> statement-breakpoint
ALTER TABLE `episodes` ADD `visual_mix_json` text;--> statement-breakpoint
ALTER TABLE `episodes` ADD `audio_config_json` text;--> statement-breakpoint
ALTER TABLE `episodes` ADD `audio_approved` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `episodes` ADD `audio_approved_at` integer;--> statement-breakpoint
ALTER TABLE `episodes` ADD `pipeline_state_json` text;