DROP INDEX "storybooks_project_sha_manifest_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "storybooks_project_sha_branch_manifest_unique" ON "storybooks" USING btree ("project_id","sha","branch","manifest_hash");
