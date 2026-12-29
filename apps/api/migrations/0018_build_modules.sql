ALTER TABLE `builds` ADD `unaffected_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `builds` ADD `modules_hash` text;