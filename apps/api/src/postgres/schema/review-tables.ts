import { boolean, index, pgTable, primaryKey, text, type AnyPgColumn } from 'drizzle-orm/pg-core';

import { time } from './columns.ts';
import { builds, snapshots } from './build-tables.ts';
import { projects, users } from './project-tables.ts';
import { platforms } from './values.ts';

// What reviewers add around a build: comments, notifications and quarantined stories (ADR 0050).
// Columns that name a user are not indexed: a user is never deleted, so nothing looks them up.

/** What a comment is: a remark, or the reason given with a denial. */
const commentKinds = ['comment', 'denial'] as const;
/** Where a webhook's messages go, and so how they are written. */
const webhookKinds = ['slack', 'generic'] as const;

/**
 * Comments on a snapshot. A root comment (`parent_id` null) opens a thread and carries its
 * resolution; a reply names the root. The story is kept beside the snapshot, so an open thread
 * can be shown on the story's snapshot in the next build of the branch.
 */
export const comments = pgTable(
  'comments',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    buildId: text('build_id')
      .notNull()
      .references(() => builds.id),
    snapshotId: text('snapshot_id')
      .notNull()
      .references(() => snapshots.id),
    platform: text('platform', { enum: platforms }).notNull(),
    storyId: text('story_id').notNull(),
    variant: text('variant').notNull(),
    parentId: text('parent_id').references((): AnyPgColumn => comments.id),
    kind: text('kind', { enum: commentKinds }).notNull(),
    body: text('body').notNull(),
    authorId: text('author_id')
      .notNull()
      .references(() => users.id),
    createdAt: time('created_at').notNull(),
    editedAt: time('edited_at'),
    resolvedAt: time('resolved_at'),
    resolvedBy: text('resolved_by').references(() => users.id),
  },
  (table) => [
    // A snapshot's threads, in the order they were written.
    index('comments_snapshot_id_idx').on(table.snapshotId, table.createdAt),
    // The threads of a project, or of one of its builds: the open ones of a pull request are
    // those of the builds of its branch.
    index('comments_project_build_idx').on(table.projectId, table.buildId, table.resolvedAt),
    index('comments_build_id_idx').on(table.buildId),
    index('comments_parent_id_idx').on(table.parentId),
  ],
);

/** Where a project's build events are sent. */
export const projectWebhooks = pgTable(
  'project_webhooks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    kind: text('kind', { enum: webhookKinds }).notNull(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    /** Signs the messages of a `generic` webhook. Kept as is, since signing needs it. */
    secret: text('secret'),
    /** JSON array of the event names it wants. */
    events: text('events').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: time('created_at').notNull(),
    /** How the last delivery ended, in words for the settings page. */
    lastStatus: text('last_status'),
    lastAttemptAt: time('last_attempt_at'),
  },
  (table) => [index('project_webhooks_project_id_idx').on(table.projectId)],
);

/**
 * Stories whose changes do not block the check for now. A row covers the story in every target of
 * the platform. The primary key covers the project_id foreign key and "is this story quarantined".
 */
export const quarantinedStories = pgTable(
  'quarantined_stories',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    platform: text('platform', { enum: platforms }).notNull(),
    storyId: text('story_id').notNull(),
    variant: text('variant').notNull(),
    reason: text('reason').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: time('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.platform, table.storyId, table.variant] }),
  ],
);
