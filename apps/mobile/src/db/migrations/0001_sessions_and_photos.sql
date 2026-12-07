CREATE TABLE `measurement_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`measured_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `measurement_sessions_owner_idx` ON `measurement_sessions` (`owner_id`);--> statement-breakpoint
CREATE INDEX `measurement_sessions_owner_measured_idx` ON `measurement_sessions` (`owner_id`,`measured_at`);--> statement-breakpoint
CREATE TABLE `photos` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`taken_at` integer NOT NULL,
	`pose` text,
	`session_id` text,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`file_state` text DEFAULT 'remote' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `photos_owner_idx` ON `photos` (`owner_id`);--> statement-breakpoint
CREATE INDEX `photos_owner_taken_idx` ON `photos` (`owner_id`,`taken_at`);--> statement-breakpoint
CREATE INDEX `photos_session_idx` ON `photos` (`session_id`);--> statement-breakpoint
DROP TABLE `measurement_entries`;--> statement-breakpoint
CREATE TABLE `measurement_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT 0 NOT NULL,
	`sync_error` text,
	`session_id` text NOT NULL,
	`type_id` text NOT NULL,
	`value_cm` real NOT NULL
);
--> statement-breakpoint
CREATE INDEX `measurement_entries_owner_idx` ON `measurement_entries` (`owner_id`);--> statement-breakpoint
CREATE INDEX `measurement_entries_session_idx` ON `measurement_entries` (`session_id`);
