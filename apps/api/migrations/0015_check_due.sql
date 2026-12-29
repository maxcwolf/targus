ALTER TABLE `builds` ADD `check_due_at` integer;--> statement-breakpoint
CREATE INDEX `builds_check_due_at_idx` ON `builds` (`check_due_at`) WHERE "builds"."check_due_at" IS NOT NULL;