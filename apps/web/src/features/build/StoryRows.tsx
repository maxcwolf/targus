import { Link } from '@tanstack/react-router';
import type { Snapshot, SkipReason } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { ReviewPill, StateBadge } from '../../components/Badges.tsx';
import { formatPercent } from '../../components/format.ts';
import { OpenIcon } from '../../components/icons.tsx';
import { Initial } from '../../components/StatusCircle.tsx';
import { Tooltip } from '../../components/Tooltip.tsx';
import { decisionNames } from './decisions.ts';
import { isReviewable, matchesFilter, type SnapshotFilter } from './filters.ts';
import { ReviewButtons } from './ReviewButtons.tsx';
import { componentTitle, fullStoryName, storyName, storyNameWithVariant } from './stories.ts';
import { Thumbnail } from './Thumbnail.tsx';
import type { TableReview } from './useTableReview.ts';

const skipReasons: Record<SkipReason, string> = {
  parameter: 'Skipped by its own story parameters',
  filter: 'Left out of this run by --filter or --limit',
  unaffected: 'Not captured: nothing it uses has changed',
};

/** What there is to know about the capture beyond its state; null for most. */
function noteOf(snapshot: Snapshot): string | null {
  const { state, error, skipReason, blank } = snapshot;
  if (error !== null) return error;
  // Its status says how it was reviewed, and so not that the story is gone.
  if (state === 'removed' && isReviewable(snapshot)) return 'Removed: this build does not have it';
  if (skipReason !== null) return skipReasons[skipReason];
  return blank ? 'The capture is blank' : null;
}

function Notes(props: { readonly snapshot: Snapshot; readonly review: TableReview }): ReactElement {
  const note = noteOf(props.snapshot);
  const failure = props.review.failureOf(props.snapshot.id);
  return (
    <>
      {note === null ? null : <span className="story-note">{note}</span>}
      {failure ? (
        <span className="story-note error-text">
          {decisionNames[failure.decision]} failed. {failure.error.message}
        </span>
      ) : null}
    </>
  );
}

function Status({ snapshot }: { readonly snapshot: Snapshot }): ReactElement {
  if (!isReviewable(snapshot)) return <StateBadge state={snapshot.state} />;
  return (
    <span className="status-cell">
      <ReviewPill review={snapshot.review} />
      {snapshot.review !== 'pending' && snapshot.reviewedBy ? (
        <Initial login={snapshot.reviewedBy} />
      ) : null}
    </span>
  );
}

export interface StoryRowProps {
  readonly buildId: string;
  readonly snapshot: Snapshot;
  readonly filter: SnapshotFilter;
  readonly review: TableReview;
  /** The row above names the story, so this one only says which variant it is. */
  readonly underStory: boolean;
}

/** One snapshot: its picture and name, which open it, its status, and the decision on it. */
export function StoryRow(props: StoryRowProps): ReactElement {
  const { buildId, snapshot, filter, review, underStory } = props;
  const to = '/builds/$buildId/snapshots/$snapshotId';
  const params = { buildId, snapshotId: snapshot.id };
  const name = storyNameWithVariant(snapshot);
  return (
    <tr id={snapshot.id} className={underStory ? 'story-row under-story' : 'story-row'}>
      <td className="story-cell">
        <Link
          to={to}
          params={params}
          search={{ filter }}
          className="story-link"
          aria-label={underStory ? name : undefined}
        >
          <Thumbnail snapshot={snapshot} />
          <span>{underStory ? snapshot.variant : name}</span>
        </Link>
        {underStory ? null : <span className="story-id">{snapshot.storyId}</span>}
        {snapshot.diffRatio === null ? null : (
          <span className="diff-ratio">{formatPercent(snapshot.diffRatio)}</span>
        )}
        <Notes snapshot={snapshot} review={review} />
      </td>
      <td>
        <Status snapshot={snapshot} />
      </td>
      <td className="actions-cell">
        {isReviewable(snapshot) ? (
          <ReviewButtons snapshots={[snapshot]} name={fullStoryName(snapshot)} review={review} />
        ) : null}
        <Tooltip text="Open snapshot">
          {() => (
            <Link
              to={to}
              params={params}
              search={{ filter }}
              className="icon-button open-snapshot"
              aria-label={`Open ${fullStoryName(snapshot)}`}
            >
              <OpenIcon />
            </Link>
          )}
        </Tooltip>
      </td>
    </tr>
  );
}

/** The heading over the variants of one story, with a decision on all of them at once. */
export function VariantsRow(props: {
  readonly variants: readonly [Snapshot, ...Snapshot[]];
  readonly review: TableReview;
}): ReactElement {
  const { variants, review } = props;
  const [first] = variants;
  const unreviewed = variants.filter((variant) => matchesFilter(variant, 'unreviewed'));
  return (
    <tr className="variants-row">
      <td className="story-cell" colSpan={2}>
        <span className="variants-name">{storyName(first)}</span>
        <span className="story-id">{first.storyId}</span>
        <span className="lighter">{variants.length} variants</span>
      </td>
      <td className="actions-cell">
        {unreviewed.length > 1 ? (
          <ReviewButtons
            snapshots={unreviewed}
            name={`every variant of ${componentTitle(first)} / ${storyName(first)}`}
            review={review}
            counted
          />
        ) : null}
      </td>
    </tr>
  );
}
