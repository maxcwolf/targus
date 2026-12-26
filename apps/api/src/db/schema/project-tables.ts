import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

// Who owns what: orgs, their projects and tokens, and the people who review. Tenant data hangs off
// org_id through projects (ADR 0007).

export const orgs = sqliteTable(
  'orgs',
  {
    id: text('id').primaryKey(),
    /**
     * The account's GitHub login, as display data. Not unique: a login changes hands, and the row of
     * an account that was renamed must not block the login's next holder (ADR 0050).
     */
    githubOrg: text('github_org').notNull(),
    installationId: integer('installation_id'),
    /**
     * GitHub's numeric id of the account (org or user) the installation belongs to, which never
     * changes hands: the org's identity (ADR 0024, ADR 0050). Null until read from the installation;
     * cleared when the installation changes.
     */
    githubAccountId: integer('github_account_id'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    // One org per account. SQLite treats NULLs as distinct, so orgs not read yet never collide.
    uniqueIndex('orgs_github_account_id_unique').on(table.githubAccountId),
    // GitHub logins ignore case, so a lookup by login does too.
    index('orgs_github_org_lower_idx').on(sql`lower(${table.githubOrg})`),
  ],
);

export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => orgs.id),
    /** `owner/name` as GitHub spells it; compared without case. */
    repo: text('repo').notNull(),
    name: text('name').notNull(),
    defaultBranch: text('default_branch').notNull().default('main'),
    /**
     * The hash of the project's only token before `project_tokens` existed. No longer read, and
     * only ever cleared, when that token is revoked: it stays so the Worker that predates
     * `project_tokens` can authenticate while the new one rolls out, or after a rollback. A later
     * migration drops it (ADR 0050).
     */
    tokenHash: text('token_hash'),
    /** Differing pixels a story may have and still be `unchanged`; null for the server's default. */
    maxDiffPixels: integer('max_diff_pixels'),
    /** Whether targus comments on the project's pull requests. */
    prComments: integer('pr_comments', { mode: 'boolean' }).notNull().default(false),
    /** When the project was deleted; its rows stay until they are purged. Null while it is live. */
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('projects_org_id_idx').on(table.orgId),
    // One live project per GitHub repository, whatever the case it is spelled in. A deleted
    // project does not hold on to its repository.
    uniqueIndex('projects_repo_lower_unique')
      .on(sql`lower(${table.repo})`)
      .where(sql`${table.deletedAt} IS NULL`),
    uniqueIndex('projects_token_hash_unique').on(table.tokenHash),
  ],
);

/**
 * The tokens CI publishes a project's builds with. The raw token is shown once; only its SHA-256
 * is kept, and `hint`, its last four characters, tells one from another in a list.
 */
export const projectTokens = sqliteTable(
  'project_tokens',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull(),
    /** Null for a token made before hints were kept, whose characters nobody has. */
    hint: text('hint'),
    /** The reviewer who made it; null for one made with the admin token. */
    createdBy: text('created_by').references(() => users.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
    /** A revoked token authenticates nothing; its row stays so the list can show it. */
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    uniqueIndex('project_tokens_token_hash_unique').on(table.tokenHash),
    index('project_tokens_project_id_idx').on(table.projectId),
  ],
);

/** GitHub users who signed in to the review UI. */
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  githubId: integer('github_id').notNull().unique(),
  login: text('login').notNull(),
  avatarUrl: text('avatar_url').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  lastLoginAt: integer('last_login_at', { mode: 'timestamp_ms' }).notNull(),
});

/**
 * Review UI sessions. The raw session id lives only in the (signed) `targus_session` cookie;
 * the table keeps its SHA-256, so a read of D1 yields no usable session (ADR 0015).
 */
export const sessions = sqliteTable(
  'sessions',
  {
    idHash: text('id_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  },
  // user_id covers the foreign key; expires_at serves the cleanup of expired sessions at sign-in.
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
);

/**
 * Cached answers to "is this user a member of this GitHub org", re-checked after an hour
 * (plan.md section 5.2). The primary key covers the user_id foreign key.
 */
export const orgMemberships = sqliteTable(
  'org_memberships',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    orgId: text('org_id')
      .notNull()
      .references(() => orgs.id),
    member: integer('member', { mode: 'boolean' }).notNull(),
    checkedAt: integer('checked_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.orgId] }),
    index('org_memberships_org_id_idx').on(table.orgId),
  ],
);
