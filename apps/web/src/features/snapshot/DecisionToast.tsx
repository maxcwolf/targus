import { Link } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Toast } from '../../components/Toast.tsx';
import type { SnapshotFilter } from '../build/index.ts';
import type { CommentsPanelState } from './useCommentsPanel.ts';
import type { ToastState } from './useToast.ts';

/**
 * What came of the last decision. After a denial it offers to say why: the review may have moved on, so
 * the link leads to the comments of the story that was denied.
 */
export function DecisionToast(props: {
  readonly toast: ToastState;
  /** The snapshot on screen. */
  readonly snapshot: Snapshot;
  readonly filter: SnapshotFilter;
  readonly comments: CommentsPanelState | null;
}): ReactElement {
  const { toast, snapshot, filter, comments } = props;
  const { unexplainedId } = toast;
  // With its comments on screen the box is there already.
  const isShown = comments?.open === true && unexplainedId === snapshot.id;
  const action =
    unexplainedId === null || isShown ? null : (
      <Link
        to="/builds/$buildId/snapshots/$snapshotId"
        params={{ buildId: snapshot.buildId, snapshotId: unexplainedId }}
        search={{ filter, comments: 'open' }}
      >
        Add a reason
      </Link>
    );
  return <Toast message={toast.message} id={toast.id} action={action} />;
}
