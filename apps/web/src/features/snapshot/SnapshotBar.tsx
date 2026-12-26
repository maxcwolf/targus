import { Link } from '@tanstack/react-router';
import type { BuildWithSummary, Snapshot } from '@targus/core/browser';
import type { ReactElement, ReactNode } from 'react';

import { ReviewBadge, StateBadge } from '../../components/Badges.tsx';
import { useIsPhone } from '../../components/breakpoints.ts';
import { deviceLabel, formatDateTime } from '../../components/format.ts';
import { ChevronLeftIcon } from '../../components/icons.tsx';
import { PathText } from '../../components/PathText.tsx';
import { StepNav } from '../../components/StepNav.tsx';
import { StatusCircle } from '../../components/StatusCircle.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import { Tooltip } from '../../components/Tooltip.tsx';
import {
  componentTitle,
  isReviewable,
  type SnapshotFilter,
  storyNameWithVariant,
} from '../build/index.ts';
import { QuarantineMark } from '../quarantine/index.ts';
import type { ViewerMode, ViewerState } from './useViewer.ts';

const modes: readonly { id: ViewerMode; label: string }[] = [
  { id: 'one-up', label: '1 up' },
  { id: 'two-up', label: '2 up' },
  { id: 'slider', label: 'Slider' },
];

export interface SnapshotBarProps {
  readonly item: BuildWithSummary;
  readonly snapshot: Snapshot;
  readonly filter: SnapshotFilter;
  /** What the build page shows when the reviewer goes back. */
  readonly backFilter: SnapshotFilter;
  readonly viewer: ViewerState;
  readonly previous: Snapshot | undefined;
  readonly next: Snapshot | undefined;
  readonly position: string;
  readonly actions: ReactNode;
  /** Shows and hides the comments, while there are any to show. */
  readonly commentsButton: ReactNode;
  /** The story's other captures in this build, if any. */
  readonly variants: ReactNode;
  /** Opens the list of stories on a small screen, where the sidebar is a drawer. */
  readonly storiesButton: ReactNode;
}

/**
 * "Buttons/Icon Button : Primary". On a phone only what follows the last "/" is seen, so that the
 * title is one line and the story's own name is on it.
 */
function Title({ snapshot }: { readonly snapshot: Snapshot }): ReactElement {
  const component = componentTitle(snapshot);
  const folders = component.slice(0, component.lastIndexOf('/') + 1);
  const name = `${component.slice(folders.length)} : ${storyNameWithVariant(snapshot)}`;
  return (
    <h1 className="snapshot-title" title={`${folders}${name}`}>
      {folders === '' ? null : (
        <span className="title-folders">
          <PathText text={folders} />
        </span>
      )}
      {name}
    </h1>
  );
}

/** "by octocat on 2 Nov 2026, 11:00"; nothing until somebody has decided. */
export function ReviewedBy({ snapshot }: { readonly snapshot: Snapshot }): ReactElement | null {
  const { reviewedBy, reviewedAt } = snapshot;
  if (!reviewedBy || !reviewedAt) return null;
  return (
    <span className="lighter">
      by {reviewedBy} on {formatDateTime(reviewedAt)}
    </span>
  );
}

function TitleBlock(props: SnapshotBarProps): ReactElement {
  const { item, snapshot, storiesButton } = props;
  const { build, summary } = item;
  // A line more would take from the capture there; SnapshotFacts has it, below.
  const phone = useIsPhone();
  return (
    <div className="bar-title">
      <Tooltip text="Back to the build (Esc)">
        {(describedBy) => (
          <Link
            to="/builds/$buildId"
            params={{ buildId: build.id }}
            search={{ filter: props.backFilter }}
            hash={snapshot.id}
            // Not where we are: the router would say so of every address this page's starts with.
            activeOptions={{ exact: true }}
            className="icon-button back"
            aria-label={`Back to build ${build.number}`}
            aria-describedby={describedBy}
          >
            <ChevronLeftIcon />
          </Link>
        )}
      </Tooltip>
      <div className="bar-title-text">
        <Title snapshot={snapshot} />
        <p className="subline" title={`Build ${build.number} on ${build.branch}`}>
          <StatusCircle status={summary.status} size={8} />
          Build {build.number} on <span className="mono">{build.branch}</span> ·{' '}
          {deviceLabel(build)}
        </p>
        <p className="meta">
          <StateBadge state={snapshot.state} />
          {isReviewable(snapshot) ? <ReviewBadge review={snapshot.review} /> : null}
          <QuarantineMark snapshot={snapshot} />
          {phone ? null : <ReviewedBy snapshot={snapshot} />}
        </p>
        {props.variants}
      </div>
      {phone ? props.commentsButton : null}
      {storiesButton}
    </div>
  );
}

/** The sticky header: back + title, the mode switch, previous/next and the decision buttons. */
export function SnapshotBar(props: SnapshotBarProps): ReactElement {
  const { viewer } = props;
  const phone = useIsPhone();
  return (
    <div className="snapshot-bar">
      <TitleBlock {...props} />
      <Tabs
        label="Viewer mode"
        items={modes}
        active={viewer.mode}
        onSelect={viewer.setMode}
        segmented
      />
      <div className="bar-actions">
        {/* On a phone it is beside the title: here it would take a row from the capture. */}
        {phone ? null : props.commentsButton}
        <StepNav
          label="Snapshots"
          position={props.position}
          previous={props.previous}
          next={props.next}
          link={(target, link) => (
            <Link
              {...link}
              to="/builds/$buildId/snapshots/$snapshotId"
              params={{ buildId: props.item.build.id, snapshotId: target.id }}
              search={{ filter: props.filter }}
            />
          )}
        />
        {props.actions}
      </div>
    </div>
  );
}
