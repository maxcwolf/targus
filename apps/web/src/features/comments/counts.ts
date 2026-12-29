import { useQuery } from '@tanstack/react-query';
import type { BuildCommentsResponse, Snapshot, SnapshotCommentCounts } from '@targus/core/browser';

import { plural } from '../../components/format.ts';
import { countComments, queryKeys } from '../../api-client/index.ts';
import { useFeature } from '../auth/index.ts';

/** A snapshot as the pages have it: `withCommentCounts` puts the counts on those with comments. */
export type CountedSnapshot = Snapshot & {
  readonly commentCounts?: Pick<SnapshotCommentCounts, 'comments' | 'unresolved'>;
};

export interface CommentCounts {
  readonly counts: BuildCommentsResponse | undefined;
  readonly loading: boolean;
  readonly error: Error | null;
  readonly retry: () => void;
}

/**
 * How many comments the build's snapshots have. Nothing is asked while comments are off, nor while the
 * build is `uploading`: threads are carried over to its snapshots, which it does not have yet.
 */
export function useCommentCounts(buildId: string, uploading: boolean): CommentCounts {
  const enabled = useFeature('comments');
  const query = useQuery({
    queryKey: queryKeys.comments(buildId),
    queryFn: () => countComments(buildId),
    enabled: enabled && !uploading,
  });
  return {
    counts: query.data,
    loading: query.isLoading,
    error: query.error,
    retry: () => void query.refetch(),
  };
}

/** The snapshots with their counts. Those without comments stay the same objects. */
export function withCommentCounts(
  snapshots: readonly Snapshot[],
  counts: BuildCommentsResponse | undefined,
): readonly CountedSnapshot[] {
  if (!counts || counts.snapshots.length === 0) return snapshots;
  const bySnapshot = new Map(counts.snapshots.map((count) => [count.snapshotId, count]));
  return snapshots.map((snapshot) => {
    const commentCounts = bySnapshot.get(snapshot.id);
    return commentCounts ? { ...snapshot, commentCounts } : snapshot;
  });
}

/** Whether a thread on the snapshot is still open. */
export function hasUnresolvedComments({ commentCounts }: CountedSnapshot): boolean {
  return commentCounts !== undefined && commentCounts.unresolved > 0;
}

/** "3 comments, 1 unresolved". */
export function countsLabel({
  comments,
  unresolved,
}: Pick<SnapshotCommentCounts, 'comments' | 'unresolved'>): string {
  const all = plural(comments, 'comment');
  return unresolved === 0 ? all : `${all}, ${String(unresolved)} unresolved`;
}
