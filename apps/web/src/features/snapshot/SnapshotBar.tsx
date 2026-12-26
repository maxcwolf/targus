import { Link } from '@tanstack/react-router';
import type { BuildWithSummary, Snapshot } from '@targus/core/browser';
import type { ReactElement, ReactNode } from 'react';

import { ReviewBadge, StateBadge } from '../../components/Badges.tsx';
import { deviceLabel, formatDateTime } from '../../components/format.ts';
import { ChevronLeftIcon, ChevronRightIcon } from '../../components/icons.tsx';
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
  /** The story's other captures in this build, if any. */
  readonly variants: ReactNode;
  /** Opens the list of stories on a small screen, where the sidebar is a drawer. */
  readonly storiesButton: ReactNode;
}

function StepLink(props: {
  readonly item: BuildWithSummary;
  readonly filter: SnapshotFilter;
  readonly target: Snapshot | undefined;
  readonly label: 'Previous' | 'Next';
  readonly title: string;
}): ReactElement {
  const icon = props.label === 'Previous' ? <ChevronLeftIcon /> : <ChevronRightIcon />;
  const { target, title } = props;
  return (
    <Tooltip text={title}>
      {(describedBy) =>
        target ? (
          <Link
            className="icon-button"
            to="/builds/$buildId/snapshots/$snapshotId"
            params={{ buildId: props.item.build.id, snapshotId: target.id }}
            search={{ filter: props.filter }}
            aria-label={props.label}
            aria-describedby={describedBy}
          >
            {icon}
          </Link>
        ) : (
          <span className="icon-button disabled" aria-disabled="true">
            {icon}
          </span>
        )
      }
    </Tooltip>
  );
}

function TitleBlock(props: SnapshotBarProps): ReactElement {
  const { item, snapshot, storiesButton } = props;
  const { build, summary } = item;
  const title = `${componentTitle(snapshot)} : ${storyNameWithVariant(snapshot)}`;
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
        <h1 className="snapshot-title" title={title}>
          <PathText text={title} />
        </h1>
        <p className="subline" title={`Build ${build.number} on ${build.branch}`}>
          <StatusCircle status={summary.status} size={8} />
          Build {build.number} on <span className="mono">{build.branch}</span> ·{' '}
          {deviceLabel(build)}
        </p>
        <p className="meta">
          <StateBadge state={snapshot.state} />
          {isReviewable(snapshot) ? <ReviewBadge review={snapshot.review} /> : null}
          {snapshot.reviewedBy && snapshot.reviewedAt ? (
            <span className="lighter">
              by {snapshot.reviewedBy} on {formatDateTime(snapshot.reviewedAt)}
            </span>
          ) : null}
        </p>
        {props.variants}
      </div>
      {storiesButton}
    </div>
  );
}

/** The sticky header: back + title, the mode switch, previous/next and the decision buttons. */
export function SnapshotBar(props: SnapshotBarProps): ReactElement {
  const { viewer } = props;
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
        <StepNav
          label="Snapshots"
          position={props.position}
          previous={
            <StepLink
              item={props.item}
              filter={props.filter}
              target={props.previous}
              label="Previous"
              title="Previous (k or ←)"
            />
          }
          next={
            <StepLink
              item={props.item}
              filter={props.filter}
              target={props.next}
              label="Next"
              title="Next (j or →)"
            />
          }
        />
        {props.actions}
      </div>
    </div>
  );
}
