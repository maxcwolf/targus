import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { listBuilds, queryKeys, uploadPollInterval } from '../../api-client/index.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ErrorView, NotFound, RefetchNotice } from '../errors/index.ts';
import { FirstBuildSteps } from '../onboarding/index.ts';
import { BuildRow } from './BuildRow.tsx';
import { LoadMoreBuilds } from './LoadMoreBuilds.tsx';
import { QuarantineLine } from './QuarantineLine.tsx';
import { useProjects } from './useProjects.ts';
import './projects.css';

/** The project's builds a page at a time, read again for as long as one of them is uploading. */
function useBuilds(projectId: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.builds(projectId),
    queryFn: ({ pageParam }) => listBuilds(projectId, { cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: ({ state }) =>
      uploadPollInterval(
        (state.data?.pages ?? []).flatMap((page) => page.builds.map(({ build }) => build)),
        state.dataUpdatedAt,
      ),
  });
}

/** The project's builds, a page at a time: the newest page first, older ones on request. */
function BuildsList({ project }: { readonly project: ProjectSummary }): ReactElement {
  const builds = useBuilds(project.id);
  if (builds.isPending) return <Skeleton label="Loading builds…" rows={6} />;
  // Only a failed first page replaces the list; a failed later page is shown beside it.
  if (builds.isLoadingError) return <ErrorView error={builds.error} missing="project" />;
  const items = builds.data.pages.flatMap((page) => page.builds);
  const stale = <RefetchNotice error={builds.isRefetchError ? builds.error : null} />;
  if (items.length === 0) {
    return (
      <>
        {stale}
        <FirstBuildSteps project={project} title="No builds yet" />
        <p className="muted">
          No token at hand? Create one in the{' '}
          <Link to="/projects/$projectId/settings" params={{ projectId: project.id }}>
            project&apos;s settings
          </Link>
          .
        </p>
      </>
    );
  }
  return (
    <>
      {stale}
      <ul className="card list-card">
        {items.map((item) => (
          <BuildRow key={item.build.id} item={item} repo={project.repo} />
        ))}
      </ul>
      {builds.hasNextPage ? (
        <LoadMoreBuilds
          loading={builds.isFetchingNextPage}
          error={builds.isFetchNextPageError ? builds.error : null}
          onLoadMore={() => void builds.fetchNextPage()}
        />
      ) : null}
    </>
  );
}

/** `/projects/$projectId`: the project's builds, newest first. */
export function BuildsPage({ projectId }: { readonly projectId: string }): ReactElement {
  const projects = useProjects();
  if (projects.isPending) return <Skeleton label="Loading…" rows={6} />;
  if (projects.isLoadingError) return <ErrorView error={projects.error} />;
  const project = projects.data.projects.find((candidate) => candidate.id === projectId);
  if (!project) return <NotFound message="No project with this id, or you cannot see it." />;
  return (
    <section>
      <PageTitle parts={[project.name]} />
      <RefetchNotice error={projects.error} />
      <header className="page-header">
        <h1 className="page-title">{project.name}</h1>
        <p className="mono muted">{project.repo}</p>
      </header>
      <QuarantineLine projectId={project.id} />
      <p className="section-label">Builds</p>
      <BuildsList project={project} />
    </section>
  );
}
