-- Hand-written note (ADR 0050): apply before deploying the Worker that reads these tables. The old
-- Worker keeps serving meanwhile, except that it cannot create a project. First check that no
-- repository has two projects, which this must return nothing for:
--   SELECT lower(repo) FROM projects GROUP BY lower(repo) HAVING count(*) > 1
CREATE TABLE `project_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`hint` text,
	`created_by` text,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	`revoked_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_tokens_token_hash_unique` ON `project_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `project_tokens_project_id_idx` ON `project_tokens` (`project_id`);--> statement-breakpoint
CREATE TABLE `comments` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`build_id` text NOT NULL,
	`snapshot_id` text NOT NULL,
	`platform` text NOT NULL,
	`story_id` text NOT NULL,
	`variant` text NOT NULL,
	`parent_id` text,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`author_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`edited_at` integer,
	`resolved_at` integer,
	`resolved_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`build_id`) REFERENCES `builds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`snapshot_id`) REFERENCES `snapshots`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`resolved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `comments_snapshot_id_idx` ON `comments` (`snapshot_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `comments_project_build_idx` ON `comments` (`project_id`,`build_id`,`resolved_at`);--> statement-breakpoint
CREATE INDEX `comments_build_id_idx` ON `comments` (`build_id`);--> statement-breakpoint
CREATE INDEX `comments_parent_id_idx` ON `comments` (`parent_id`);--> statement-breakpoint
CREATE TABLE `project_webhooks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`secret` text,
	`events` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_status` text,
	`last_attempt_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `project_webhooks_project_id_idx` ON `project_webhooks` (`project_id`);--> statement-breakpoint
CREATE TABLE `quarantined_stories` (
	`project_id` text NOT NULL,
	`platform` text NOT NULL,
	`story_id` text NOT NULL,
	`variant` text NOT NULL,
	`reason` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`project_id`, `platform`, `story_id`, `variant`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `project_files` (
	`project_id` text NOT NULL,
	`hash` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`project_id`, `hash`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `storybooks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`sha` text NOT NULL,
	`branch` text NOT NULL,
	`pr_number` integer,
	`storybook_version` text,
	`manifest_hash` text NOT NULL,
	`files` text NOT NULL,
	`file_count` integer NOT NULL,
	`total_bytes` integer NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`ready_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `storybooks_project_sha_manifest_unique` ON `storybooks` (`project_id`,`sha`,`manifest_hash`);--> statement-breakpoint
CREATE INDEX `storybooks_project_branch_idx` ON `storybooks` (`project_id`,`branch`,`created_at`);--> statement-breakpoint
DROP INDEX `orgs_github_org_unique`;--> statement-breakpoint
-- Hand-written: an account that was renamed can have an org row per login. Its newest row keeps
-- the account id and the others go back to "not read yet", which locks nobody out.
UPDATE `orgs` SET `github_account_id` = NULL WHERE EXISTS (
	SELECT 1 FROM `orgs` AS `newer`
	WHERE `newer`.`github_account_id` = `orgs`.`github_account_id`
		AND (
			`newer`.`created_at` > `orgs`.`created_at`
			OR (`newer`.`created_at` = `orgs`.`created_at` AND `newer`.`id` > `orgs`.`id`)
		)
);--> statement-breakpoint
CREATE UNIQUE INDEX `orgs_github_account_id_unique` ON `orgs` (`github_account_id`);--> statement-breakpoint
CREATE INDEX `orgs_github_org_lower_idx` ON `orgs` (lower("github_org"));--> statement-breakpoint
-- Hand-written, in place of the table rebuild drizzle-kit generates: `projects` is referenced by
-- foreign keys D1 cannot switch off, and `token_hash` only has to become nullable. A new column
-- takes over its values and its name. The Worker that predates this migration still reads it.
DROP INDEX `projects_repo_unique`;--> statement-breakpoint
DROP INDEX `projects_token_hash_unique`;--> statement-breakpoint
ALTER TABLE `projects` ADD `token_hash_nullable` text;--> statement-breakpoint
UPDATE `projects` SET `token_hash_nullable` = `token_hash`;--> statement-breakpoint
ALTER TABLE `projects` DROP COLUMN `token_hash`;--> statement-breakpoint
ALTER TABLE `projects` RENAME COLUMN `token_hash_nullable` TO `token_hash`;--> statement-breakpoint
CREATE UNIQUE INDEX `projects_token_hash_unique` ON `projects` (`token_hash`);--> statement-breakpoint
ALTER TABLE `projects` ADD `max_diff_pixels` integer;--> statement-breakpoint
ALTER TABLE `projects` ADD `pr_comments` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `projects` ADD `deleted_at` integer;--> statement-breakpoint
-- Fails, and the whole migration with it, when two projects name one repository in different
-- cases: only their owner can say which one stays. See the query at the top of this file.
CREATE UNIQUE INDEX `projects_repo_lower_unique` ON `projects` (lower("repo")) WHERE "projects"."deleted_at" IS NULL;--> statement-breakpoint
-- Hand-written: the token each project has becomes its first row in `project_tokens`, under the
-- project's own id. Its last four characters were never stored, so `hint` stays NULL.
INSERT INTO `project_tokens` (`id`, `project_id`, `name`, `token_hash`, `created_at`)
	SELECT `id`, `id`, 'Default', `token_hash`, `created_at` FROM `projects`;--> statement-breakpoint
ALTER TABLE `builds` ADD `target` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `builds` ADD `runtime` text;--> statement-breakpoint
ALTER TABLE `builds` ADD `ci_url` text;--> statement-breakpoint
ALTER TABLE `builds` ADD `cli_version` text;--> statement-breakpoint
ALTER TABLE `builds` ADD `skipped_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `builds` ADD `partial` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `builds` ADD `first_build` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `builds` ADD `abandoned_at` integer;--> statement-breakpoint
ALTER TABLE `builds` ADD `stories_hash` text;--> statement-breakpoint
CREATE INDEX `builds_branch_platform_target_idx` ON `builds` (`project_id`,`branch`,`platform`,`target`,`number`);--> statement-breakpoint
CREATE INDEX `builds_in_progress_created_at_idx` ON `builds` (`created_at`) WHERE "builds"."status" = 'in_progress';--> statement-breakpoint
ALTER TABLE `snapshots` ADD `project_id` text;--> statement-breakpoint
ALTER TABLE `snapshots` ADD `diff_pixels` integer;--> statement-breakpoint
ALTER TABLE `snapshots` ADD `diff_threshold` real;--> statement-breakpoint
ALTER TABLE `snapshots` ADD `diff_include_anti_aliasing` integer;--> statement-breakpoint
ALTER TABLE `snapshots` ADD `ignored_regions` text;--> statement-breakpoint
ALTER TABLE `snapshots` ADD `skip_reason` text;--> statement-breakpoint
-- Hand-written: copy each snapshot's project from its build, for the states a story's history shows.
-- Almost every row is `unchanged`; nothing reads the project of those, and D1 limits the rows written
-- in a day. Results the old Worker stores between this migration and the deploy miss it: run this
-- statement once more after deploying.
UPDATE `snapshots` SET `project_id` = (
	SELECT `builds`.`project_id` FROM `builds` WHERE `builds`.`id` = `snapshots`.`build_id`
) WHERE `project_id` IS NULL AND `state` NOT IN ('unchanged', 'skipped');--> statement-breakpoint
CREATE INDEX `snapshots_story_history_idx` ON `snapshots` (`project_id`,`story_id`,`variant`) WHERE "snapshots"."state" NOT IN ('unchanged', 'skipped');--> statement-breakpoint
CREATE INDEX `project_images_hash_idx` ON `project_images` (`hash`);
