import type { BuildRecord } from '../../src/ports/build-repository.ts';
import {
  maxCarriedBuilds,
  type CommentRecord,
  type CommentRepository,
  type NewComment,
} from '../../src/ports/comment-repository.ts';
import type { UserRepository } from '../../src/ports/user-repository.ts';
import { compareText, foreignKeyViolation } from './d1-semantics.ts';
import type { InMemoryBuilds } from './in-memory-builds.ts';

// The in-memory double of the comments repository. It and the adapters run one contract suite
// (test/support/contracts/comment.contract.ts).

interface StoredComment extends NewComment {
  readonly editedAt: Date | null;
  readonly resolved: { readonly userId: string; readonly at: Date } | null;
}

export interface InMemoryComments extends CommentRepository {
  readonly all: StoredComment[];
}

/** The parents a comment names, as D1's foreign keys require. */
interface CommentParents {
  readonly builds: Pick<InMemoryBuilds, 'builds' | 'findSnapshotById'>;
  readonly users: Pick<UserRepository, 'findById'>;
}

function toRecordWith({ builds, users }: CommentParents) {
  const userOf = async (id: string) => {
    const user = await users.findById(id);
    return { id, login: user?.login ?? '', avatarUrl: user?.avatarUrl ?? '' };
  };
  return async (comment: StoredComment): Promise<CommentRecord> => {
    const { id, projectId, buildId, snapshotId, parentId, kind, body, resolved } = comment;
    const resolver = resolved === null ? null : await userOf(resolved.userId);
    return {
      id,
      projectId,
      buildId,
      buildNumber: builds.builds.find((build) => build.id === buildId)?.number ?? 0,
      snapshotId,
      parentId,
      kind,
      body,
      author: await userOf(comment.authorId),
      createdAt: comment.createdAt.toISOString(),
      editedAt: comment.editedAt?.toISOString() ?? null,
      resolvedAt: resolved?.at.toISOString() ?? null,
      resolvedBy: resolver?.login ?? null,
    };
  };
}

/** The ids of the last builds before `build` of its line and scope. */
function earlierBuilds(builds: readonly BuildRecord[], build: BuildRecord): string[] {
  const fields = ['projectId', 'branch', 'prNumber', 'platform', 'target'] as const;
  return builds
    .filter((b) => fields.every((field) => b[field] === build[field]) && b.number < build.number)
    .sort((a, b) => b.number - a.number)
    .slice(0, maxCarriedBuilds)
    .map((b) => b.id);
}

export function createInMemoryComments(parents: CommentParents): InMemoryComments {
  const all: StoredComment[] = [];
  const toRecord = toRecordWith(parents);
  const listThreads = (threads: ReadonlySet<string>): Promise<CommentRecord[]> =>
    Promise.all(
      all
        .filter((c) => threads.has(c.parentId ?? c.id))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || compareText(a.id, b.id))
        .map(toRecord),
    );
  const patch = (id: string, fields: Partial<StoredComment>): Promise<void> => {
    const index = all.findIndex((comment) => comment.id === id);
    const comment = all[index];
    if (comment !== undefined) all[index] = { ...comment, ...fields };
    return Promise.resolve();
  };
  return {
    all,
    async create(comment) {
      const author = await parents.users.findById(comment.authorId);
      const snapshot = await parents.builds.findSnapshotById(comment.snapshotId);
      if (author === null || snapshot === null) return foreignKeyViolation('comments');
      all.push({ ...comment, editedAt: null, resolved: null });
    },
    async findById(id) {
      const comment = all.find((c) => c.id === id);
      return comment === undefined ? null : toRecord(comment);
    },
    listThread: (id) => listThreads(new Set([id])),
    listForSnapshot(build, { id, storyId, variant }) {
      const earlier = earlierBuilds(parents.builds.builds, build);
      const isCarried = (c: StoredComment): boolean =>
        c.resolved === null &&
        c.storyId === storyId &&
        c.variant === variant &&
        earlier.includes(c.buildId);
      const threads = all.filter(
        (c) => c.parentId === null && (c.snapshotId === id || isCarried(c)),
      );
      return listThreads(new Set(threads.map((c) => c.id)));
    },
    edit: (id, body, editedAt) => patch(id, { body, editedAt }),
    setResolved: (id, by) => patch(id, { resolved: by }),
  };
}
