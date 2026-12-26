import type { Build, Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { isReviewable } from '../build/index.ts';
import { CommentsPanel } from '../comments/index.ts';
import type { CommentsPanelState } from './useCommentsPanel.ts';
import type { SnapshotReview } from './useSnapshotReview.ts';

/** The comments on the snapshot, while they are shown. */
export function SnapshotComments(props: {
  readonly build: Build;
  readonly snapshot: Snapshot;
  readonly review: SnapshotReview;
  readonly comments: CommentsPanelState | null;
}): ReactElement | null {
  const { build, snapshot, review, comments } = props;
  if (!comments?.open) return null;
  const denial = {
    blocked: review.blocked,
    busy: review.review.isPending,
    deny: (reason: string) => review.decide('deny', reason),
  };
  return (
    <CommentsPanel
      build={build}
      snapshotId={snapshot.id}
      review={snapshot.review}
      denial={isReviewable(snapshot) ? denial : null}
      writeRequest={comments.writeRequest}
      onClose={comments.close}
    />
  );
}
