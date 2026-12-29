CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"subject" text NOT NULL,
	"channel" text NOT NULL,
	"build_number" integer DEFAULT 0 NOT NULL,
	"build_version" integer DEFAULT 0 NOT NULL,
	"state" text NOT NULL,
	"event" text,
	"remote_id" bigint,
	"rev" integer DEFAULT 1 NOT NULL,
	"due_at" timestamp (3) with time zone,
	"leased_until" timestamp (3) with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_subject_channel_unique" ON "notifications" USING btree ("project_id","subject","channel");--> statement-breakpoint
CREATE INDEX "notifications_due_at_idx" ON "notifications" USING btree ("due_at") WHERE "notifications"."due_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "builds_pr_idx" ON "builds" USING btree ("project_id","pr_number","platform","target","number") WHERE "builds"."pr_number" IS NOT NULL;