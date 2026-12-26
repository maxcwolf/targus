import { Link } from '@tanstack/react-router';
import { isSetAside, type Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { buttonClass } from '../../components/button-class.ts';
import { isReviewable, reviewedFilter } from '../build/index.ts';
import { hasUnresolvedComments } from '../comments/index.ts';

/** The end of a review: how the build's changes were decided, and the way back to it. */
export function ReviewDone(props: {
  readonly buildId: string;
  readonly buildNumber: number;
  readonly snapshots: readonly Snapshot[];
}): ReactElement {
  const changes = props.snapshots.filter((s) => isReviewable(s) && !isSetAside(s));
  const denied = changes.filter((snapshot) => snapshot.review === 'denied').length;
  const approved = changes.length - denied;
  const unresolved = props.snapshots.filter(hasUnresolvedComments).length;
  return (
    <Banner
      tone="success"
      action={
        <Link
          to="/builds/$buildId"
          params={{ buildId: props.buildId }}
          search={{ filter: reviewedFilter(props.snapshots) }}
          className={buttonClass({ size: 'small' })}
        >
          Go to build {props.buildNumber}
        </Link>
      }
    >
      <strong>All changes reviewed:</strong> {approved} approved, {denied} denied.
      {unresolved === 0 ? null : (
        <>
          {' '}
          <Link
            to="/builds/$buildId"
            params={{ buildId: props.buildId }}
            search={{ filter: 'unresolved' }}
          >
            {unresolved} {unresolved === 1 ? 'story has' : 'stories have'} unresolved comments
          </Link>
          .
        </>
      )}
    </Banner>
  );
}
