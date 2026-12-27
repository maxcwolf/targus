import { Link } from '@tanstack/react-router';
import { isSetAside, type Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { buttonClass } from '../../components/button-class.ts';
import { plural } from '../../components/format.ts';
import {
  isReviewable,
  matchesFilter,
  reviewedFilter,
  type OtherBuild,
  type SnapshotFilter,
} from '../build/index.ts';
import { hasUnresolvedComments } from '../comments/index.ts';

/** The way to the next device or platform of the commit that waits for a review. */
function NextBuild({ sibling, name }: OtherBuild): ReactElement {
  return (
    <>
      {' '}
      Next:{' '}
      <Link
        to="/builds/$buildId"
        params={{ buildId: sibling.id }}
        search={{ filter: 'unreviewed' }}
      >
        {name}, {sibling.pendingCount} to review
      </Link>
    </>
  );
}

/** A sentence that starts with a link to some of the build's stories. */
function StoriesLink(props: {
  readonly buildId: string;
  readonly filter: SnapshotFilter;
  readonly link: string;
  /** The rest of the sentence. */
  readonly children: string;
}): ReactElement {
  return (
    <>
      {' '}
      <Link
        to="/builds/$buildId"
        params={{ buildId: props.buildId }}
        search={{ filter: props.filter }}
      >
        {props.link}
      </Link>
      {props.children}
    </>
  );
}

/**
 * The end of a review: how the build's changes were decided, what else holds its check back, and the
 * way back to it.
 */
export function ReviewDone(props: {
  readonly buildId: string;
  readonly buildNumber: number;
  readonly snapshots: readonly Snapshot[];
  readonly next: OtherBuild | undefined;
}): ReactElement {
  const changes = props.snapshots.filter((s) => isReviewable(s) && !isSetAside(s));
  const denied = changes.filter((snapshot) => snapshot.review === 'denied').length;
  const approved = changes.length - denied;
  const failed = props.snapshots.filter((snapshot) => matchesFilter(snapshot, 'error')).length;
  const unresolved = props.snapshots.filter(hasUnresolvedComments).length;
  return (
    <Banner
      tone={failed === 0 ? 'success' : 'warning'}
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
      {failed === 0 ? null : (
        <StoriesLink
          buildId={props.buildId}
          filter="error"
          link={`${plural(failed, 'snapshot')} failed to render`}
        >
          , so the check still fails.
        </StoriesLink>
      )}
      {unresolved === 0 ? null : (
        <StoriesLink
          buildId={props.buildId}
          filter="unresolved"
          link={`${plural(unresolved, 'snapshot')} ${unresolved === 1 ? 'has' : 'have'} unresolved comments`}
        >
          .
        </StoriesLink>
      )}
      {props.next === undefined ? null : <NextBuild {...props.next} />}
    </Banner>
  );
}
