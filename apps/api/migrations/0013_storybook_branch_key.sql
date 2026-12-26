-- Hand-written note (ADR 0052): a Storybook is keyed by its branch too, so that a new branch does
-- not take the Storybook of the branch whose commit it starts at. The table is still empty wherever
-- `publishedStorybook` was never turned on. Apply before deploying the Worker that names the key.
DROP INDEX `storybooks_project_sha_manifest_unique`;--> statement-breakpoint
CREATE UNIQUE INDEX `storybooks_project_sha_branch_manifest_unique` ON `storybooks` (`project_id`,`sha`,`branch`,`manifest_hash`);
