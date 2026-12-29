import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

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
export const comments = sqliteTable(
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
    parentId: text('parent_id').references((): AnySQLiteColumn => comments.id),
    kind: text('kind', { enum: commentKinds }).notNull(),
    body: text('body').notNull(),
    authorId: text('author_id')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    editedAt: integer('edited_at', { mode: 'timestamp_ms' }),
    resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' }),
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
export const projectWebhooks = sqliteTable(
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
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    /** How the last delivery ended: `ok`, or the code of the error (`deliveryErrorText` of core). */
    lastStatus: text('last_status'),
    lastAttemptAt: integer('last_attempt_at', { mode: 'timestamp_ms' }),
  },
  (table) => [index('project_webhooks_project_id_idx').on(table.projectId)],
);

/**
 * What each channel was last told of a subject, and the message it is still to get (ADR 0063): the
 * memory that keeps a message from being sent twice, and the queue of those to send.
 */
export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    /** JSON: a line of builds (`laneOf` of core), a comment, or a pull request (`pr:<number>`). */
    subject: text('subject').notNull(),
    /** The id of a webhook, or `pr` for the comment on a pull request. */
    channel: text('channel').notNull(),
    /** The build the state is of, and its `review_version` then; an older one changes nothing. */
    buildNumber: integer('build_number').notNull().default(0),
    buildVersion: integer('build_version').notNull().default(0),
    state: text('state').notNull(),
    /** JSON `NotificationEvent` of core; null when the state is not worth a message. */
    event: text('event'),
    /** GitHub's id of the comment on the pull request. */
    remoteId: integer('remote_id'),
    /** Counts the messages, so that sending one does not settle the next. */
    rev: integer('rev').notNull().default(1),
    /** When to send the message; null when there is none to send. */
    dueAt: integer('due_at', { mode: 'timestamp_ms' }),
    /** Until when somebody is sending it. */
    leasedUntil: integer('leased_until', { mode: 'timestamp_ms' }),
    attempts: integer('attempts').notNull().default(0),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    // In this order one statement reaches every webhook of a subject.
    uniqueIndex('notifications_subject_channel_unique').on(
      table.projectId,
      table.subject,
      table.channel,
    ),
    index('notifications_due_at_idx')
      .on(table.dueAt)
      .where(sql`${table.dueAt} IS NOT NULL`),
  ],
);

/**
 * Stories whose changes do not block the check for now. A row covers the story in every target of
 * the platform. The primary key covers the project_id foreign key and "is this story quarantined".
 */
export const quarantinedStories = sqliteTable(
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
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.platform, table.storyId, table.variant] }),
  ],
);
