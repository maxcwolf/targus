import { Link, useNavigate } from '@tanstack/react-router';
import type { GetBuildResponse } from '@targus/core/browser';
import { type ReactElement, useDeferredValue, useEffect } from 'react';

import { useAnnounce } from '../../components/Announcer.tsx';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { plural } from '../../components/format.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { UnsavedComments } from '../comments/index.ts';
import { ActionError, ErrorView, RefetchNotice } from '../errors/index.ts';
import { BuildActions } from './BuildActions.tsx';
import { BuildCounters } from './BuildCounters.tsx';
import { BuildHeader } from './BuildHeader.tsx';
import { BuildNotices } from './BuildNotices.tsx';
import { FailedDecisions } from './FailedDecisions.tsx';
import { effectiveFilter, matchesFilter, type SnapshotFilter } from './filters.ts';
import { ReviewProgress } from './ReviewProgress.tsx';
import { SnapshotTable } from './SnapshotTable.tsx';
import { fullStoryName, matchesQuery } from './stories.ts';
import { StorySearch, useStoryQuery } from './StorySearch.tsx';
import { type LoadedBuildData, useBuildData } from './useBuildData.ts';
import './build.css';

export interface BuildPageProps {
  readonly buildId: string;
  readonly filter: SnapshotFilter | undefined;
}

/**
 * Puts the filter the page opened on in the address, once the build has its snapshots. The default
 * follows from what is left to do, so without this, deciding the last change would swap the table
 * for another list under the reviewer.
 */
function usePinnedFilter(buildId: string, opened: SnapshotFilter | undefined): void {
  const navigate = useNavigate();
  useEffect(() => {
    if (opened === undefined) return;
    void navigate({
      to: '/builds/$buildId',
      params: { buildId },
      search: { filter: opened },
      hash: true,
      replace: true,
      resetScroll: false,
    });
  }, [navigate, buildId, opened]);
}

/** The counters that filter the table, the search and the actions, over the table. */
function Toolbar(props: {
  readonly data: LoadedBuildData;
  readonly active: SnapshotFilter;
}): ReactElement {
  const { data, active } = props;
  const { snapshots } = data;
  const { build } = data.build;
  const navigate = useNavigate();
  return (
    <div className="toolbar">
      <BuildCounters
        snapshots={snapshots}
        active={active}
        onSelect={(filter) => {
          void navigate({
            to: '/builds/$buildId',
            params: { buildId: build.id },
            search: { filter },
            resetScroll: false,
          });
        }}
      />
      <div className="toolbar-side">
        <BuildActions
          buildId={build.id}
          pending={snapshots.filter((snapshot) => matchesFilter(snapshot, 'unreviewed'))}
          uploading={build.status === 'in_progress'}
        />
        <StorySearch />
      </div>
    </div>
  );
}

/** Why a build has no snapshots to show, and what to do about it; null when there is no more to say. */
function whyEmpty({ build }: GetBuildResponse): ReactElement | null {
  const { status, abandonedAt, prunedAt } = build;
  if (abandonedAt !== null) {
    return (
      <EmptyState title="The run did not finish">
        <p>
          It opened this build and sent no results for two hours, so it was probably cancelled. Run
          the CI job again: its new build takes over the check.
        </p>
      </EmptyState>
    );
  }
  if (status === 'in_progress') {
    return (
      <EmptyState title="Capturing">
        <p>
          The stories appear here when the run has finished. This page looks for them by itself.
        </p>
      </EmptyState>
    );
  }
  return prunedAt === null ? null : <EmptyState title="Nothing changed in this build" />;
}

interface SnapshotsProps {
  readonly data: LoadedBuildData;
  readonly active: SnapshotFilter;
}

function Snapshots({ data, active }: SnapshotsProps): ReactElement {
  const { snapshots } = data;
  // The box answers to each key at once; the table follows when there is time for it.
  const query = useDeferredValue(useStoryQuery());
  const shown = snapshots.filter((s) => matchesFilter(s, active) && matchesQuery(s, query));
  useAnnounce(query, `${plural(shown.length, 'snapshot')} found`);
  const { counts, loading, error, retry } = data.comments;
  if (data.snapshotsLoading || (active === 'unresolved' && loading)) {
    return <Skeleton label="Loading snapshots…" rows={6} />;
  }
  if (active === 'unresolved' && error !== null && counts === undefined) {
    // None is known to have any, which is not to say that none has.
    return (
      <ActionError
        what="Could not count the comments"
        error={error}
        action={
          <Button size="small" onClick={retry}>
            Try again
          </Button>
        }
      />
    );
  }
  const reason = snapshots.length === 0 ? whyEmpty(data.build) : null;
  if (reason !== null) return reason;
  return (
    <SnapshotTable
      projectId={data.build.build.projectId}
      buildId={data.build.build.id}
      snapshots={snapshots}
      shown={shown}
      filter={active}
      query={query}
    />
  );
}

/** What the filter's stories have in common, and what becomes of them. */
function FilterNote({ data, active }: SnapshotsProps): ReactElement | null {
  const { build, counts } = data.build;
  if (active === 'error' && counts.error > 0) {
    return (
      <p className="filter-note">
        These stories threw an error while rendering, so there is no image to review. The check
        passes once a later build renders them.
      </p>
    );
  }
  if (active !== 'quarantined') return null;
  return (
    <p className="filter-note">
      Changes and errors of quarantined stories do not hold the check back.{' '}
      <Link to="/projects/$projectId/quarantine" params={{ projectId: build.projectId }}>
        All quarantined stories
      </Link>
    </p>
  );
}

function LoadedBuild(props: {
  readonly data: LoadedBuildData;
  readonly filter: SnapshotFilter | undefined;
}): ReactElement {
  const { data, filter } = props;
  const { build, snapshots, project, refetchError, snapshotsLoading } = data;
  const buildId = build.build.id;
  const active = effectiveFilter(filter, snapshots);
  const settled = build.build.status !== 'in_progress' && !snapshotsLoading;
  usePinnedFilter(buildId, filter === undefined && settled ? active : undefined);
  return (
    <section>
      <PageTitle parts={[`Build ${String(build.build.number)}`, project?.name]} />
      <RefetchNotice error={refetchError} />
      <FailedDecisions buildId={buildId} snapshots={snapshots} />
      <UnsavedComments buildId={buildId} snapshots={snapshots} nameOf={fullStoryName} />
      <BuildNotices item={build} project={project} snapshots={snapshots} />
      <BuildHeader item={build} project={project} snapshots={snapshots} />
      <p className="section-label">Snapshots</p>
      <div className="card snapshots-card">
        <Toolbar data={data} active={active} />
        <ReviewProgress snapshots={snapshots} />
        <FilterNote data={data} active={active} />
        <Snapshots data={data} active={active} />
      </div>
    </section>
  );
}

/** `/builds/$buildId`: the header, the info card, the counters and the table of snapshots. */
export function BuildPage({ buildId, filter }: BuildPageProps): ReactElement {
  const data = useBuildData(buildId);
  if (data.status === 'pending') return <Skeleton label="Loading build…" rows={8} />;
  if (data.status === 'error') return <ErrorView error={data.error} missing="build" />;
  return <LoadedBuild key={buildId} data={data} filter={filter} />;
}
