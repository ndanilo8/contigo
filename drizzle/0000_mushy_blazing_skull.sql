CREATE TABLE `bucket_item` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`grp` text NOT NULL,
	`added_by` integer NOT NULL,
	`done_at` text,
	`proof_r2_key` text,
	`proof_thumb_key` text,
	FOREIGN KEY (`added_by`) REFERENCES `partner`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `couple` (
	`id` integer PRIMARY KEY NOT NULL,
	`together_since_utc` text NOT NULL,
	`anchor_tz` text DEFAULT 'Europe/Berlin' NOT NULL,
	`next_reunion` text,
	`anniversary` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `letter` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`opens_at` text NOT NULL,
	`sealed_at` text NOT NULL,
	`from_partner` integer NOT NULL,
	`photos` text DEFAULT '[]' NOT NULL,
	`opened_at` text,
	FOREIGN KEY (`from_partner`) REFERENCES `partner`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `login_attempt` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ip` text NOT NULL,
	`attempted_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `memory` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`r2_key` text NOT NULL,
	`thumb_key` text NOT NULL,
	`taken_on` text NOT NULL,
	`place` text,
	`caption` text,
	`added_by` integer NOT NULL,
	`visit_tag` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`added_by`) REFERENCES `partner`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `milestone` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`date` text,
	`photo_r2_key` text,
	`caption` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `milestone_kind_unique` ON `milestone` (`kind`);--> statement-breakpoint
CREATE TABLE `partner` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`birthday` text NOT NULL,
	`city` text NOT NULL,
	`tz` text NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`gender` text NOT NULL,
	`role` text NOT NULL,
	`passphrase_hash` text NOT NULL,
	`avatar_key` text
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`partner_id` integer NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`partner_id`) REFERENCES `partner`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `song` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`spotify_id` text NOT NULL,
	`spotify_type` text NOT NULL,
	`title` text NOT NULL,
	`artist` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`added_by` integer NOT NULL,
	`added_on` text NOT NULL,
	`is_our_song` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`added_by`) REFERENCES `partner`(`id`) ON UPDATE no action ON DELETE no action
);
