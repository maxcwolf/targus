ALTER TABLE "builds" ADD COLUMN "unaffected_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "builds" ADD COLUMN "modules_hash" text;