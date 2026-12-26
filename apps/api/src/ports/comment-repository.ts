import type { Comment, Platform } from '@targus/core';

import type { BuildRecord, SnapshotRecord } from './build-repository.ts';

/** A comment to store. A reply names the comment that opened its thread as `parentId`. */
export interface NewComment {
  readonly id: string;
  readonly projectId: string;
  readonly buildId: string;
  readonly snapshotId: string;
  readonly platform: Platform;
  readonly storyId: string;
  readonly variant: string;
  readonly parentId: string | null;
  readonly kind: Comment['kind'];
  readonly body: string;
  readonly authorId: string;
  readonly createdAt: Date;
}

/** A stored comment, with its author and the number of its build. */
export interface CommentRecord extends Comment {
  readonly projectId: string;
  readonly buildId: string;
  readonly buildNumber: number;
  readonly snapshotId: string;
  readonly parentId: string | null;
  /** Set on the comment that opened the thread; the login of who resolved it. */
  readonly resolvedAt: string | null;
  readonly resolvedBy: string | null;
}

/** A thread as `countForBuild` finds it, with the snapshot of the build it is shown on. */
export interface CountedThread {
  readonly snapshotId: string;
  /** Its first comment and the replies. */
  readonly comments: number;
  readonly resolved: boolean;
}

/** How many earlier builds are searched for threads that are still open. */
export const maxCarriedBuilds = 100;

/** The `comments` table. Lists are oldest first. */
export interface CommentRepository {
  create(comment: NewComment): Promise<void>;
  /** A comment of any project; the caller authorizes it through its project. */
  findById(id: string): Promise<CommentRecord | null>;
  /** The comment that opened the thread `id`, and its replies. */
  listThread(id: string): Promise<CommentRecord[]>;
  /**
   * The comments of every thread on `snapshot` of `build`, and of those carried over to it: on the
   * same story and variant in the last `maxCarriedBuilds` builds before it of the same line and scope,
   * and not resolved before `build` was made. One resolved since stays, so that it can be opened again
   * where it was resolved.
   */
  listForSnapshot(
    build: BuildRecord,
    snapshot: Pick<SnapshotRecord, 'id' | 'storyId' | 'variant'>,
  ): Promise<CommentRecord[]>;
  /** Every thread `listForSnapshot` finds for the snapshots of `build`, in no order. */
  countForBuild(build: BuildRecord): Promise<CountedThread[]>;
  edit(id: string, body: string, editedAt: Date): Promise<void>;
  /** Mark the thread `id` resolved by a user at a time, or open again with null. */
  setResolved(id: string, by: { readonly userId: string; readonly at: Date } | null): Promise<void>;
}
