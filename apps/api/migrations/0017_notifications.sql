CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`subject` text NOT NULL,
	`channel` text NOT NULL,
	`build_number` integer DEFAULT 0 NOT NULL,
	`build_version` integer DEFAULT 0 NOT NULL,
	`state` text NOT NULL,
	`event` text,
	`remote_id` integer,
	`rev` integer DEFAULT 1 NOT NULL,
	`due_at` integer,
	`leased_until` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_subject_channel_unique` ON `notifications` (`project_id`,`subject`,`channel`);--> statement-breakpoint
CREATE INDEX `notifications_due_at_idx` ON `notifications` (`due_at`) WHERE "notifications"."due_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `builds_pr_idx` ON `builds` (`project_id`,`pr_number`,`platform`,`target`,`number`) WHERE "builds"."pr_number" IS NOT NULL;