ALTER TABLE "builds" ADD COLUMN "removals_to_confirm" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "confirm_removal" boolean DEFAULT false NOT NULL;