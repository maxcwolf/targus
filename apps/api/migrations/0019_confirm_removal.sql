ALTER TABLE `builds` ADD `removals_to_confirm` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `snapshots` ADD `confirm_removal` integer DEFAULT false NOT NULL;