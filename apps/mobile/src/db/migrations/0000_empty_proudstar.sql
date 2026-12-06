CREATE TABLE `checkins` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`at` integer NOT NULL,
	`mood` integer NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `checkins_owner_idx` ON `checkins` (`owner_id`);--> statement-breakpoint
CREATE INDEX `checkins_owner_at_idx` ON `checkins` (`owner_id`,`at`);--> statement-breakpoint
CREATE TABLE `dose_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`medication_id` text NOT NULL,
	`dose_mg` real NOT NULL,
	`effective_from` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `dose_changes_owner_idx` ON `dose_changes` (`owner_id`);--> statement-breakpoint
CREATE TABLE `kv` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `measurement_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`type_id` text NOT NULL,
	`measured_at` integer NOT NULL,
	`value_cm` real NOT NULL
);
--> statement-breakpoint
CREATE INDEX `measurement_entries_owner_idx` ON `measurement_entries` (`owner_id`);--> statement-breakpoint
CREATE INDEX `measurement_entries_owner_measured_idx` ON `measurement_entries` (`owner_id`,`measured_at`);--> statement-breakpoint
CREATE TABLE `measurement_types` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`key` text,
	`custom_name` text,
	`sort_order` integer NOT NULL,
	`archived` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `measurement_types_owner_idx` ON `measurement_types` (`owner_id`);--> statement-breakpoint
CREATE TABLE `medications` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`name` text NOT NULL,
	`schedule` text NOT NULL,
	`active` integer NOT NULL,
	`started_on` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `medications_owner_idx` ON `medications` (`owner_id`);--> statement-breakpoint
CREATE TABLE `profile` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`height_cm` real NOT NULL,
	`start_weight_kg` real NOT NULL,
	`start_date` text NOT NULL,
	`goal_weight_kg` real NOT NULL
);
--> statement-breakpoint
CREATE INDEX `profile_owner_idx` ON `profile` (`owner_id`);--> statement-breakpoint
CREATE TABLE `reminder_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`kind` text NOT NULL,
	`schedule` text NOT NULL,
	`enabled` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `reminder_rules_owner_idx` ON `reminder_rules` (`owner_id`);--> statement-breakpoint
CREATE TABLE `shots` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`medication_id` text NOT NULL,
	`taken_at` integer NOT NULL,
	`dose_mg` real NOT NULL,
	`site` text NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `shots_owner_idx` ON `shots` (`owner_id`);--> statement-breakpoint
CREATE INDEX `shots_owner_taken_idx` ON `shots` (`owner_id`,`taken_at`);--> statement-breakpoint
CREATE TABLE `side_effects` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`checkin_id` text NOT NULL,
	`tag` text NOT NULL,
	`custom_name` text,
	`severity` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `side_effects_owner_idx` ON `side_effects` (`owner_id`);--> statement-breakpoint
CREATE TABLE `weight_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`measured_at` integer NOT NULL,
	`weight_kg` real NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `weight_entries_owner_idx` ON `weight_entries` (`owner_id`);--> statement-breakpoint
CREATE INDEX `weight_entries_owner_measured_idx` ON `weight_entries` (`owner_id`,`measured_at`);