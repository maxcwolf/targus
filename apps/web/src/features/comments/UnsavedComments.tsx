import { Link } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { hasDraft, useDrafts } from '../../components/drafts.ts';
import { type CommentChange, subjectOf } from './changes.ts';
import { useFailedChanges } from './useComments.ts';

const lost: Record<CommentChange['kind'], string> = {
  open: 'Your comment is kept as a draft',
  reply: 'Your reply is kept as a draft',
  edit: 'Your new text is kept as a draft',
  resolve: 'A thread was not resolved or opened again',
};

export interface UnsavedCommentsProps {
  readonly buildId: string;
  readonly snapshots: readonly Snapshot[];
  readonly nameOf: (snapshot: Snapshot) => string;
  /** The snapshot whose comments are on screen, which say so themselves. */
  readonly shownId?: string | undefined;
}

/**
 * The comments of this build that could not be stored, wherever the reviewer has gone since: what was
 * sent and then failed would otherwise be missed.
 */
export function UnsavedComments(props: UnsavedCommentsProps): ReactElement | null {
  const { buildId, snapshots, nameOf, shownId } = props;
  const { failures, dismiss } = useFailedChanges(buildId);
  useDrafts();
  const elsewhere = failures.flatMap((failure) => {
    const { snapshotId, kind } = failure.change;
    const snapshot = snapshots.find(({ id }) => id === snapshotId);
    // Whoever cancelled the draft, or cleared it, has seen why it was one.
    const isOver = kind !== 'resolve' && !hasDraft(subjectOf(failure.change));
    return !snapshot || snapshotId === shownId || isOver ? [] : [{ failure, snapshot }];
  });
  if (elsewhere.length === 0) return null;
  return (
    <Banner tone="error" role="alert" label="Comments not saved">
      <p>
        <strong>Comments not saved.</strong>
      </p>
      <ul className="banner-list">
        {elsewhere.map(({ failure, snapshot }) => (
          <li key={failure.id}>
            <Link
              to="/builds/$buildId/snapshots/$snapshotId"
              params={{ buildId, snapshotId: snapshot.id }}
              search={{ filter: 'all', comments: 'open' }}
            >
              {nameOf(snapshot)}
            </Link>
            : {failure.error.message} {lost[failure.change.kind]}.{' '}
            <Button
              size="small"
              aria-label={`Dismiss ${nameOf(snapshot)}`}
              onClick={() => {
                dismiss(failure);
              }}
            >
              Dismiss
            </Button>
          </li>
        ))}
      </ul>
    </Banner>
  );
}
