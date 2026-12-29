-- Hand-written note (ADR 0050): apply before the host that reads these tables serves. A host that
-- predates it keeps serving meanwhile, except that it cannot create a project. First check that no
-- repository has two projects, which this must return nothing for:
--   SELECT lower(repo) FROM projects GROUP BY lower(repo) HAVING count(*) > 1
CREATE TABLE "project_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"hint" text,
	"created_by" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"last_used_at" timestamp (3) with time zone,
	"revoked_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "comments" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"build_id" text NOT NULL,
	"snapshot_id" text NOT NULL,
	"platform" text NOT NULL,
	"story_id" text NOT NULL,
	"variant" text NOT NULL,
	"parent_id" text,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"author_id" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"edited_at" timestamp (3) with time zone,
	"resolved_at" timestamp (3) with time zone,
	"resolved_by" text
);
--> statement-breakpoint
CREATE TABLE "project_webhooks" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"secret" text,
	"events" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"last_status" text,
	"last_attempt_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "quarantined_stories" (
	"project_id" text NOT NULL,
	"platform" text NOT NULL,
	"story_id" text NOT NULL,
	"variant" text NOT NULL,
	"reason" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "quarantined_stories_project_id_platform_story_id_variant_pk" PRIMARY KEY("project_id","platform","story_id","variant")
);
--> statement-breakpoint
CREATE TABLE "project_files" (
	"project_id" text NOT NULL,
	"hash" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "project_files_project_id_hash_pk" PRIMARY KEY("project_id","hash")
);
--> statement-breakpoint
CREATE TABLE "storybooks" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"sha" text NOT NULL,
	"branch" text NOT NULL,
	"pr_number" integer,
	"storybook_version" text,
	"manifest_hash" text NOT NULL,
	"files" text NOT NULL,
	"file_count" integer NOT NULL,
	"total_bytes" integer NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"ready_at" timestamp (3) with time zone
);
--> statement-breakpoint
ALTER TABLE "orgs" DROP CONSTRAINT "orgs_github_org_unique";--> statement-breakpoint
DROP INDEX "projects_repo_unique";--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "token_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "target" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "runtime" text;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "ci_url" text;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "cli_version" text;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "skipped_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "partial" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "first_build" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "abandoned_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "stories_hash" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "max_diff_pixels" integer;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "pr_comments" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "deleted_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "project_id" text;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "diff_pixels" integer;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "diff_threshold" double precision;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "diff_include_anti_aliasing" boolean;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "ignored_regions" text;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "skip_reason" text;--> statement-breakpoint
ALTER TABLE "project_tokens" ADD CONSTRAINT "project_tokens_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_tokens" ADD CONSTRAINT "project_tokens_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_build_id_builds_id_fk" FOREIGN KEY ("build_id") REFERENCES "public"."builds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_snapshot_id_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."snapshots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_parent_id_comments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."comments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_webhooks" ADD CONSTRAINT "project_webhooks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_webhooks" ADD CONSTRAINT "project_webhooks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantined_stories" ADD CONSTRAINT "quarantined_stories_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantined_stories" ADD CONSTRAINT "quarantined_stories_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_files" ADD CONSTRAINT "project_files_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storybooks" ADD CONSTRAINT "storybooks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_tokens_token_hash_unique" ON "project_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "project_tokens_project_id_idx" ON "project_tokens" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "comments_snapshot_id_idx" ON "comments" USING btree ("snapshot_id","created_at");--> statement-breakpoint
CREATE INDEX "comments_project_build_idx" ON "comments" USING btree ("project_id","build_id","resolved_at");--> statement-breakpoint
CREATE INDEX "comments_build_id_idx" ON "comments" USING btree ("build_id");--> statement-breakpoint
CREATE INDEX "comments_parent_id_idx" ON "comments" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "project_webhooks_project_id_idx" ON "project_webhooks" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "storybooks_project_sha_manifest_unique" ON "storybooks" USING btree ("project_id","sha","manifest_hash");--> statement-breakpoint
CREATE INDEX "storybooks_project_branch_idx" ON "storybooks" USING btree ("project_id","branch","created_at");--> statement-breakpoint
CREATE INDEX "builds_branch_platform_target_idx" ON "builds" USING btree ("project_id","branch","platform","target","number");--> statement-breakpoint
CREATE INDEX "builds_in_progress_created_at_idx" ON "builds" USING btree ("created_at") WHERE "builds"."status" = 'in_progress';--> statement-breakpoint
-- Hand-written: an account that was renamed can have an org row per login. Its newest row keeps
-- the account id and the others go back to "not read yet", which locks nobody out.
UPDATE "orgs" SET "github_account_id" = NULL WHERE EXISTS (
	SELECT 1 FROM "orgs" AS "newer"
	WHERE "newer"."github_account_id" = "orgs"."github_account_id"
		AND (
			"newer"."created_at" > "orgs"."created_at"
			OR ("newer"."created_at" = "orgs"."created_at" AND "newer"."id" > "orgs"."id")
		)
);--> statement-breakpoint
CREATE UNIQUE INDEX "orgs_github_account_id_unique" ON "orgs" USING btree ("github_account_id");--> statement-breakpoint
CREATE INDEX "orgs_github_org_lower_idx" ON "orgs" USING btree (lower("github_org"));--> statement-breakpoint
CREATE INDEX "project_images_hash_idx" ON "project_images" USING btree ("hash");--> statement-breakpoint
-- Fails, and the whole migration with it, when two projects name one repository in different
-- cases: only their owner can say which one stays. See the query at the top of this file.
CREATE UNIQUE INDEX "projects_repo_lower_unique" ON "projects" USING btree (lower("repo")) WHERE "projects"."deleted_at" IS NULL;--> statement-breakpoint
-- Hand-written: copy each snapshot's project from its build, for the states a story's history shows,
-- as in SQLite. Results an old host stores after this migration miss it: run this statement once more
-- when the last old host is gone.
UPDATE "snapshots" SET "project_id" = "builds"."project_id"
	FROM "builds" WHERE "builds"."id" = "snapshots"."build_id" AND "snapshots"."project_id" IS NULL
		AND "snapshots"."state" NOT IN ('unchanged', 'skipped');--> statement-breakpoint
CREATE INDEX "snapshots_story_history_idx" ON "snapshots" USING btree ("project_id","story_id","variant") WHERE "snapshots"."state" NOT IN ('unchanged', 'skipped');--> statement-breakpoint
-- Hand-written: the token each project has becomes its first row in "project_tokens", under the
-- project's own id. Its last four characters were never stored, so "hint" stays NULL.
INSERT INTO "project_tokens" ("id", "project_id", "name", "token_hash", "created_at")
	SELECT "id", "id", 'Default', "token_hash", "created_at" FROM "projects";
