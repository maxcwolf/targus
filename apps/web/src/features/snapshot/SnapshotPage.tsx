import { Link } from '@tanstack/react-router';
import {
  type BuildWithSummary,
  displayPixelRatio,
  type ProjectSummary,
  type Snapshot,
} from '@targus/core/browser';
import type { ReactElement } from 'react';

import { useAnnounce } from '../../components/Announcer.tsx';
import { reviewLabel, stateLabel } from '../../components/format.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { SidebarLayout } from '../../components/SidebarLayout.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { Toast } from '../../components/Toast.tsx';
import {
  type Baseline,
  componentTitle,
  FailedDecisions,
  fullStoryName,
  isReviewable,
  type SnapshotFilter,
  storyNameWithVariant,
  useBaseline,
  useBuildData,
} from '../build/index.ts';
import { ErrorView, NotFound, RefetchNotice } from '../errors/index.ts';
import { StoryHistory } from '../history/index.ts';
import { QuarantineSection } from '../quarantine/index.ts';
import { ReviewActions } from './ReviewActions.tsx';
import { ReviewDone } from './ReviewDone.tsx';
import { SnapshotBar } from './SnapshotBar.tsx';
import { SnapshotFacts } from './SnapshotFacts.tsx';
import { SnapshotSidebar } from './SnapshotSidebar.tsx';
import { SnapshotViewer } from './SnapshotViewer.tsx';
import { StateNotice } from './StateNotice.tsx';
import { usePreload } from './useImages.ts';
import { type ReviewQueue, useReviewQueue } from './useReviewQueue.ts';
import { type SnapshotReview, useSnapshotReview } from './useSnapshotReview.ts';
import { useToast } from './useToast.ts';
import { useViewer, type ViewerState } from './useViewer.ts';
import { VariantLinks } from './VariantLinks.tsx';
import type { ViewerLabels } from './ViewerModes.tsx';
import './SnapshotPage.css';

export interface SnapshotPageProps {
  readonly buildId: string;
  readonly snapshotId: string;
  readonly filter: SnapshotFilter | undefined;
}

interface DetailProps {
  readonly item: BuildWithSummary;
  readonly project: ProjectSummary | undefined;
  readonly snapshots: readonly Snapshot[];
  readonly snapshot: Snapshot;
  readonly filter: SnapshotFilter | undefined;
  readonly refetchError: Error | null;
}

/** Which build each capture is from, the baseline's as a link to it. */
function viewerLabels(item: BuildWithSummary, baseline: Baseline): ViewerLabels {
  const on = ({ build }: BuildWithSummary): string => `Build ${build.number} on ${build.branch}`;
  return {
    baseline: baseline ? (
      <Link
        to="/builds/$buildId"
        params={{ buildId: baseline.build.id }}
        search={{ filter: 'all' }}
      >
        {on(baseline)}
      </Link>
    ) : (
      <span className="lighter">{baseline === null ? 'none' : '…'}</span>
    ),
    current: <span className="lighter">{on(item)}</span>,
  };
}

/**
 * The bar and the comparison, then what is known about it. On a phone the first two together are as
 * tall as the screen (`.snapshot-fold`), so that no decision is made on a capture half out of sight.
 */
function SnapshotContent(props: {
  readonly bar: ReactElement;
  readonly detail: DetailProps;
  readonly viewer: ViewerState;
  readonly finished: boolean;
}): ReactElement {
  const { item, snapshots, snapshot } = props.detail;
  const { build } = item;
  const baseline = useBaseline(build.baselineBuildId);
  return (
    <>
      <div className="snapshot-fold">
        {props.bar}
        <div className="snapshot-content">
          <FailedDecisions buildId={build.id} snapshots={snapshots} />
          {props.finished ? (
            <ReviewDone buildId={build.id} buildNumber={build.number} snapshots={snapshots} />
          ) : null}
          <StateNotice snapshot={snapshot} />
          <SnapshotViewer
            snapshot={snapshot}
            viewer={props.viewer}
            labels={viewerLabels(item, baseline)}
            pixelRatio={displayPixelRatio(build)}
          />
        </div>
      </div>
      <div className="snapshot-more">
        <SnapshotFacts build={build} snapshot={snapshot} baseline={baseline} />
        {/* A story that is gone cannot be flaky. */}
        {snapshot.state === 'removed' && snapshot.quarantine === undefined ? null : (
          <QuarantineSection key={snapshot.id} {...{ build, snapshots, snapshot }} />
        )}
        <StoryHistory
          projectId={build.projectId}
          story={{
            storyId: snapshot.storyId,
            variant: snapshot.variant,
            platform: build.platform,
          }}
          currentSnapshotId={snapshot.id}
        />
      </div>
    </>
  );
}

/** "Button : Primary, Changed, Unreviewed, 3 of 12", for who cannot see that the page moved on. */
function announcement(snapshot: Snapshot, position: string): string {
  const review = isReviewable(snapshot) ? [reviewLabel(snapshot.review)] : [];
  return [
    `${componentTitle(snapshot)} : ${storyNameWithVariant(snapshot)}`,
    stateLabel(snapshot.state),
    ...review,
    position,
  ].join(', ');
}

const positionIn = ({ index, list }: ReviewQueue): string =>
  `${String(index + 1)} of ${String(list.length)}`;

/** The title of the tab: the story, its build and the project. */
function DetailTitle({ item, project, snapshot }: DetailProps): ReactElement {
  const story = `${componentTitle(snapshot)} : ${storyNameWithVariant(snapshot)}`;
  return <PageTitle parts={[story, `Build ${String(item.build.number)}`, project?.name]} />;
}

function DetailBar(props: {
  readonly detail: DetailProps;
  readonly viewer: ViewerState;
  readonly queue: ReviewQueue;
  readonly review: SnapshotReview;
  readonly storiesButton: ReactElement;
}): ReactElement {
  const { detail, queue, review } = props;
  const { snapshot, snapshots } = detail;
  return (
    <SnapshotBar
      item={detail.item}
      snapshot={snapshot}
      filter={queue.filter}
      backFilter={review.backFilter}
      viewer={props.viewer}
      previous={review.previous}
      next={review.next}
      position={positionIn(queue)}
      storiesButton={props.storiesButton}
      variants={<VariantLinks snapshots={snapshots} snapshot={snapshot} filter={queue.filter} />}
      actions={
        <ReviewActions
          review={snapshot.review}
          reviewable={isReviewable(snapshot)}
          blocked={review.blocked}
          busy={review.review.isPending}
          onDecide={review.decide}
          undoes={queue.undoable ? fullStoryName(queue.undoable) : null}
          onUndo={review.undo}
        />
      }
    />
  );
}

function SnapshotDetail(props: DetailProps): ReactElement {
  const { item, snapshot, snapshots } = props;
  const toast = useToast();
  const queue = useReviewQueue({
    buildId: item.build.id,
    filter: props.filter,
    snapshots,
    currentId: snapshot.id,
  });
  useAnnounce(snapshot.id, announcement(snapshot, positionIn(queue)));
  const viewer = useViewer(snapshot, displayPixelRatio(item.build), toast.show);
  const review = useSnapshotReview({
    item,
    snapshots,
    snapshot,
    queue,
    images: viewer.images,
    notify: toast.show,
  });
  usePreload(
    [snapshot, review.next, queue.nextPending, review.previous],
    viewer.images === 'loaded',
  );
  const sidebar = (
    <SnapshotSidebar
      buildId={item.build.id}
      snapshots={queue.list}
      currentId={snapshot.id}
      filter={queue.filter}
    />
  );
  return (
    <SidebarLayout label="Stories" sidebar={sidebar}>
      {(storiesButton) => (
        <section className="snapshot-main">
          <DetailTitle {...props} />
          <RefetchNotice error={props.refetchError} />
          <SnapshotContent
            bar={<DetailBar {...{ viewer, queue, review, storiesButton }} detail={props} />}
            detail={props}
            viewer={viewer}
            finished={queue.finished}
          />
          <Toast message={toast.message} id={toast.id} />
        </section>
      )}
    </SidebarLayout>
  );
}

/** `/builds/$buildId/snapshots/$snapshotId`: one story's comparison and its review. */
export function SnapshotPage({ buildId, snapshotId, filter }: SnapshotPageProps): ReactElement {
  const data = useBuildData(buildId);
  if (data.status === 'pending') return <Skeleton label="Loading snapshot…" variant="viewer" />;
  if (data.status === 'error') return <ErrorView error={data.error} />;
  const snapshot = data.snapshots.find((candidate) => candidate.id === snapshotId);
  if (!snapshot) return <NotFound message="This build has no such snapshot." />;
  return (
    <SnapshotDetail
      item={data.build}
      project={data.project}
      snapshots={data.snapshots}
      snapshot={snapshot}
      filter={filter}
      refetchError={data.refetchError}
    />
  );
}
