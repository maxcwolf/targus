import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import { projects } from './project-tables.ts';

// Published Storybooks, and the files they are made of (the `publishedStorybook` feature).

/** `uploading` until every file of the manifest has arrived. */
const storybookStatuses = ['uploading', 'ready'] as const;

/**
 * The files a project uploaded, by content. Unlike `images`, nothing is shared between projects:
 * the bytes are stored per project too.
 */
export const projectFiles = sqliteTable(
  'project_files',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    hash: text('hash').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.hash] })],
);

/**
 * A static Storybook published for a commit, whose files are listed in one JSON manifest: a row
 * per file would cost a write per file and could be left half written.
 */
export const storybooks = sqliteTable(
  'storybooks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    sha: text('sha').notNull(),
    branch: text('branch').notNull(),
    prNumber: integer('pr_number'),
    storybookVersion: text('storybook_version'),
    /** SHA-256 of `files`. */
    manifestHash: text('manifest_hash').notNull(),
    /** JSON array of `{ path, hash, size }`, ordered by path. */
    files: text('files').notNull(),
    fileCount: integer('file_count').notNull(),
    totalBytes: integer('total_bytes').notNull(),
    status: text('status', { enum: storybookStatuses }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    readyAt: integer('ready_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    // A retried publish finds the row it made. The branch is part of the key because a new branch
    // starts at a commit another one has published. Also covers the project_id foreign key and
    // "the Storybook of this commit".
    uniqueIndex('storybooks_project_sha_branch_manifest_unique').on(
      table.projectId,
      table.sha,
      table.branch,
      table.manifestHash,
    ),
    // The newest Storybook of a branch.
    index('storybooks_project_branch_idx').on(table.projectId, table.branch, table.createdAt),
  ],
);
