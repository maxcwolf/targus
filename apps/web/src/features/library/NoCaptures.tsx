import { Link } from '@tanstack/react-router';
import type { Build, GetLibraryResponse, Platform, ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { EmptyState } from '../../components/EmptyState.tsx';
import { platformLabel } from '../../components/format.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';

export interface NoCapturesProps {
  readonly place: LibraryPlace;
  readonly project: ProjectSummary;
  readonly library: GetLibraryResponse;
  /** The `?story=` of the address, which another platform may have. */
  readonly story: string | undefined;
}

function BuildsLink({ project }: { readonly project: ProjectSummary }): ReactElement {
  return (
    <Link to="/projects/$projectId" params={{ projectId: project.id }}>
      Go to builds
    </Link>
  );
}

/** The way back from a branch or a build that has nothing to show. */
function AcceptedLink({ project }: { readonly project: ProjectSummary }): ReactElement {
  return (
    <LibraryLink place={{ projectId: project.id }} story={undefined}>
      See what is accepted on <span className="mono">{project.defaultBranch}</span>
    </LibraryLink>
  );
}

/** "iOS", or "iOS (ipad)". */
const scopeLabel = (platform: Platform, target: string): string =>
  `${platformLabel(platform)}${target === '' ? '' : ` (${target})`}`;

/** "iOS build", "iOS (ipad) build", or just "build" of a project that has none at all. */
function kindOfBuild({ platform, target }: GetLibraryResponse): string {
  return platform === null ? 'build' : `${scopeLabel(platform, target)} build`;
}

/** The way to what there is: the other targets of the platform asked for, else other platforms. */
function OtherCaptures({ place, library, story }: NoCapturesProps): ReactElement {
  const { platform, platforms, targets } = library;
  const others =
    platform !== null && targets.length > 0
      ? targets.map((target) => ({ platform, target }))
      : platforms.map((it) => ({ platform: it, target: '' }));
  return (
    <>
      {others.map((scope) => (
        <p key={`${scope.platform} ${scope.target}`}>
          <LibraryLink place={{ ...place, ...scope }} story={story}>
            See its {scopeLabel(scope.platform, scope.target)} captures
          </LibraryLink>
        </p>
      ))}
    </>
  );
}

function NothingAccepted(props: NoCapturesProps): ReactElement {
  const { project, library } = props;
  return (
    <EmptyState title={`No accepted ${kindOfBuild(library)} yet`}>
      <p>
        Once targus has run on <span className="mono">{project.defaultBranch}</span>, its stories
        show up here.
      </p>
      <OtherCaptures {...props} />
      <BuildsLink project={project} />
      <p>
        Is that not your default branch? Change it in the{' '}
        <Link to="/projects/$projectId/settings" params={{ projectId: project.id }}>
          project&apos;s settings
        </Link>
        .
      </p>
    </EmptyState>
  );
}

function NothingOnBranch(props: NoCapturesProps): ReactElement {
  const { place, project, library } = props;
  return (
    <EmptyState title={`No finished ${kindOfBuild(library)} on ${place.branch ?? 'this branch'}`}>
      <p>Once targus has finished one there, what it captured shows up here.</p>
      <OtherCaptures {...props} />
      <p>
        <AcceptedLink project={project} />
      </p>
      <BuildsLink project={project} />
    </EmptyState>
  );
}

function NothingInBuild(props: {
  readonly project: ProjectSummary;
  readonly build: Build;
}): ReactElement {
  const { id, number, status, prunedAt } = props.build;
  const running = status === 'in_progress';
  return (
    <EmptyState
      title={`Build ${String(number)} ${running ? 'is still running' : 'has no captures'}`}
    >
      {running ? <p>Its stories show up here as soon as it is done.</p> : null}
      {prunedAt === null ? null : <p>It is old, so its unchanged stories are no longer kept.</p>}
      <p>
        <AcceptedLink project={props.project} />
      </p>
      <Link to="/builds/$buildId" params={{ buildId: id }}>
        Go to the build
      </Link>
    </EmptyState>
  );
}

/** What a library without a single capture shows: why there is none, and where to go. */
export function NoCaptures(props: NoCapturesProps): ReactElement {
  const { project, library } = props;
  if (library.build !== null) return <NothingInBuild project={project} build={library.build} />;
  return library.basis === 'accepted' ? (
    <NothingAccepted {...props} />
  ) : (
    <NothingOnBranch {...props} />
  );
}

/** For a `?build=` that is not there. */
export function NoSuchBuild({ project }: { readonly project: ProjectSummary }): ReactElement {
  return (
    <section className="library-empty">
      <PageTitle parts={['Library', project.name]} />
      <h1 className="page-title">Library</h1>
      <EmptyState title="This build is not there">
        <p>It was deleted, or the link to it is not complete.</p>
        <p>
          <AcceptedLink project={project} />
        </p>
        <BuildsLink project={project} />
      </EmptyState>
    </section>
  );
}
