import { Link } from '@tanstack/react-router';
import type { Snapshot, SkipReason } from '@targus/core/browser';
import { memo, type ReactElement } from 'react';

import { CutBadge, QuarantineBadge, ReviewPill, StateBadge } from '../../components/Badges.tsx';
import { formatPercent, quarantinedBy } from '../../components/format.ts';
import { OpenIcon } from '../../components/icons.tsx';
import { LinkedText } from '../../components/LinkedText.tsx';
import { Initial } from '../../components/StatusCircle.tsx';
import { Tooltip } from '../../components/Tooltip.tsx';
import { variantLabel } from '../../components/variant-label.ts';
import { CommentCount } from './CommentCount.tsx';
import { isReviewable, matchesFilter, type SnapshotFilter } from './filters.ts';
import { ReviewButtons } from './ReviewButtons.tsx';
import { componentTitle, fullStoryName, storyName, storyNameWithVariant } from './stories.ts';
import { Thumbnail } from './Thumbnail.tsx';
import type { Decide, TableReview } from './useTableReview.ts';

const skipReasons: Record<SkipReason, string> = {
  parameter: 'Skipped by its own story parameters',
  filter: 'Left out of this run by --filter or --limit',
  unaffected: 'Not captured: nothing it uses has changed',
};

/**
 * Whether the picture is cut where the story should have been captured whole. A list with a fixed
 * height is not marked: it scrolls on a real device too, and a tag on every build would teach
 * people to ignore it. The snapshot's own page says that as well.
 */
const isCut = ({ clipped }: Snapshot): boolean => clipped !== null && clipped.reason !== 'inner';

const fromEarlier = 'Left out of this run, so shown as an earlier build captured it';

/** What there is to know about the capture beyond its state; null for most. */
function noteOf(snapshot: Snapshot): string | null {
  const { state, error, skipReason, blank } = snapshot;
  if (error !== null) return error;
  // Its status says how it was reviewed, and so not that the story is gone.
  if (state === 'removed' && isReviewable(snapshot)) return 'Removed: this build does not have it';
  if (skipReason !== null && state !== 'skipped') return fromEarlier;
  if (skipReason !== null) return skipReasons[skipReason];
  if (blank) return 'The capture is blank';
  return isCut(snapshot) ? 'The picture does not show all of the story' : null;
}

function Notes(props: Pick<StoryRowProps, 'snapshot' | 'failure'>): ReactElement {
  const note = noteOf(props.snapshot);
  const { quarantine } = props.snapshot;
  return (
    <>
      {note === null ? null : <span className="story-note">{note}</span>}
      {quarantine === undefined ? null : (
        <span className="story-note whole">
          {quarantinedBy(quarantine)}: <LinkedText text={quarantine.reason} />
        </span>
      )}
      {props.failure === null ? null : (
        <span className="story-note error-text">{props.failure}</span>
      )}
    </>
  );
}

function Status({ snapshot }: { readonly snapshot: Snapshot }): ReactElement {
  return (
    <span className="status-cell">
      {isReviewable(snapshot) ? (
        <ReviewPill review={snapshot.review} />
      ) : (
        <StateBadge state={snapshot.state} />
      )}
      {isReviewable(snapshot) && snapshot.review !== 'pending' && snapshot.reviewedBy ? (
        <Initial login={snapshot.reviewedBy} />
      ) : null}
      {isCut(snapshot) ? <CutBadge /> : null}
      {snapshot.quarantine === undefined ? null : <QuarantineBadge />}
    </span>
  );
}

export interface StoryRowProps {
  readonly projectId: string;
  readonly buildId: string;
  readonly snapshot: Snapshot;
  readonly filter: SnapshotFilter;
  /** A decision on it is in flight. */
  readonly busy: boolean;
  /** Why its latest decision was not saved. */
  readonly failure: string | null;
  readonly decide: Decide;
  /** The row above names the story, so this one only says which variant it is. */
  readonly underStory: boolean;
}

/**
 * One snapshot: its picture and name, which open it, its status, and the decision on it. Drawn again
 * only when one of these changes: a build can have thousands, and a decision is about one.
 */
export const StoryRow = memo(function StoryRow(props: StoryRowProps): ReactElement {
  const { buildId, snapshot, filter, underStory } = props;
  const link = {
    to: '/builds/$buildId/snapshots/$snapshotId',
    params: { buildId, snapshotId: snapshot.id },
    search: { filter },
  } as const;
  const name = storyNameWithVariant(snapshot);
  return (
    <tr id={snapshot.id} className={underStory ? 'story-row under-story' : 'story-row'}>
      <td className="story-cell">
        <Link {...link} className="story-link" aria-label={underStory ? name : undefined}>
          <Thumbnail projectId={props.projectId} snapshot={snapshot} />
          <span>{underStory ? variantLabel(snapshot.variant) : name}</span>
        </Link>
        {underStory ? null : <span className="story-id">{snapshot.storyId}</span>}
        {snapshot.diffRatio === null ? null : (
          <span className="diff-ratio">{formatPercent(snapshot.diffRatio)}</span>
        )}
        <CommentCount snapshot={snapshot} filter={filter} name={fullStoryName(snapshot)} />
        <Notes snapshot={snapshot} failure={props.failure} />
      </td>
      <td>
        <Status snapshot={snapshot} />
      </td>
      <td className="actions-cell">
        {isReviewable(snapshot) ? (
          <ReviewButtons
            snapshots={[snapshot]}
            name={fullStoryName(snapshot)}
            busy={props.busy}
            decide={props.decide}
          />
        ) : null}
        <Tooltip text="Open snapshot">
          {() => (
            <Link
              {...link}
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
});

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
            busy={unreviewed.some(({ id }) => review.inFlight.has(id))}
            decide={review.decide}
            counted
          />
        ) : null}
      </td>
    </tr>
  );
}
