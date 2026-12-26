import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { Build, GetLibraryResponse, Platform, ProjectSummary } from '@targus/core/browser';
import { type ReactElement, useState } from 'react';

import { getLibrary, queryKeys } from '../../api-client/index.ts';
import { EmptyState } from '../../components/EmptyState.tsx';
import { platformLabel } from '../../components/format.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { SidebarLayout } from '../../components/SidebarLayout.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { matchesQuery } from '../build/index.ts';
import { ErrorView, NotFound, RefetchNotice } from '../errors/index.ts';
import { useProjects } from '../projects/index.ts';
import type { LibraryPlace } from './LibraryLink.tsx';
import { LibraryOverview, LibraryTitle } from './LibraryOverview.tsx';
import { LibrarySidebar } from './LibrarySidebar.tsx';
import {
  entryTitle,
  findStory,
  type StoryEntry,
  storyEntries,
  type StoryViewId,
} from './stories.ts';
import { StoryPage } from './StoryPage.tsx';
import { componentsOf, storyTree, type TreeNode } from './tree.ts';
import { useCanvasSettings } from './useCanvasSettings.ts';
import { useOpenNodes } from './useOpenNodes.ts';
import './library.css';

export interface LibraryPageProps {
  readonly projectId: string;
  /** `?story=`: the story shown on its own, else the overview of all of them. */
  readonly story: string | undefined;
  /** `?platform=`: the platform shown, else the first that has a library (ADR 0036). */
  readonly platform: Platform | undefined;
  /** `?view=`: what the story page shows, else the captures. */
  readonly view: StoryViewId | undefined;
}

/** What the library pages share: the project, the API's answer and the search params. */
interface LibraryView {
  readonly project: ProjectSummary;
  readonly library: GetLibraryResponse;
  readonly place: LibraryPlace;
  readonly story: string | undefined;
  readonly refetchError: Error | null;
  /** The platform just asked for is still loading, so this is the one before it. */
  readonly stale: boolean;
}

interface Search {
  readonly query: string;
  readonly onQuery: (query: string) => void;
}

function EmptyLibrary({ view }: { readonly view: LibraryView }): ReactElement {
  const { project, library, place, story } = view;
  const which = library.platform === null ? '' : ` ${platformLabel(library.platform)}`;
  return (
    <section className="library-empty">
      <PageTitle parts={['Library', project.name]} />
      <RefetchNotice error={view.refetchError} />
      <LibraryTitle place={place} library={library} story={story} />
      <EmptyState title={`No accepted${which} build yet`}>
        <p>
          Once a build on <span className="mono">{project.defaultBranch}</span> passes or has every
          change approved, its stories show up here.
        </p>
        <Link to="/projects/$projectId" params={{ projectId: project.id }}>
          Go to builds
        </Link>
        <p>
          Is that not your default branch? Change it in the{' '}
          <Link to="/projects/$projectId/settings" params={{ projectId: project.id }}>
            project&apos;s settings
          </Link>
          .
        </p>
      </EmptyState>
    </section>
  );
}

const storiesOf = (nodes: readonly TreeNode[]): StoryEntry[] =>
  componentsOf(nodes).flatMap(({ stories }) => stories);

function LibraryContent(props: {
  readonly view: LibraryView;
  readonly build: Build;
  readonly search: Search;
}): ReactElement {
  const { view, build, search } = props;
  const { project, library, place, story } = view;
  const entries = storyEntries(library.stories);
  const tree = storyTree(
    entries.filter(({ variants }) => variants.some((it) => matchesQuery(it, search.query))),
  );
  const shown = storiesOf(tree);
  const selected = findStory(entries, story);
  const settings = useCanvasSettings();
  const openNodes = useOpenNodes(selected?.entry);
  const currentId = selected?.entry.storyId;
  const sidebar = <LibrarySidebar {...{ place, tree, currentId, openNodes }} {...search} />;
  const page = { place, project, build };
  return (
    <SidebarLayout label="Stories" sidebar={sidebar}>
      {(storiesButton) => (
        <section className={view.stale ? 'library-main stale' : 'library-main'}>
          <PageTitle parts={[selected && entryTitle(selected.entry), 'Library', project.name]} />
          <RefetchNotice error={view.refetchError} />
          {selected ? (
            <StoryPage
              {...page}
              {...selected}
              platforms={library.platforms}
              entries={shown.includes(selected.entry) ? shown : storiesOf(storyTree(entries))}
              settings={settings}
              storiesButton={storiesButton}
            />
          ) : (
            <LibraryOverview
              {...page}
              library={library}
              missing={story}
              count={entries.length}
              components={componentsOf(tree)}
              storiesButton={storiesButton}
            />
          )}
        </section>
      )}
    </SidebarLayout>
  );
}

function ProjectLibrary({ projectId, story, platform, view }: LibraryPageProps): ReactElement {
  const [query, onQuery] = useState('');
  const projects = useProjects();
  const library = useQuery({
    queryKey: queryKeys.library(projectId, platform ?? null),
    queryFn: () => getLibrary(projectId, platform),
    // Switching platform keeps the page, and with it the place in the sidebar, until the answer.
    placeholderData: keepPreviousData,
  });
  if (projects.isPending || library.isPending) {
    return <Skeleton label="Loading library…" variant="viewer" />;
  }
  // Only a failed first load replaces the page; a failed refetch keeps it on screen.
  if (library.isLoadingError) return <ErrorView error={library.error} />;
  if (projects.isLoadingError) return <ErrorView error={projects.error} />;
  const project = projects.data.projects.find((candidate) => candidate.id === projectId);
  if (!project) return <NotFound message="No project with this id, or you cannot see it." />;
  const page: LibraryView = {
    project,
    library: library.data,
    place: { projectId, platform, view },
    story,
    refetchError: library.error ?? projects.error,
    stale: library.isPlaceholderData,
  };
  const { build } = library.data;
  if (build === null) return <EmptyLibrary view={page} />;
  return <LibraryContent view={page} build={build} search={{ query, onQuery }} />;
}

/**
 * `/projects/$projectId/library`: the project's Storybook, as pictures. An on-device Storybook
 * cannot be hosted on the web, but the accepted captures of its stories can be browsed the same
 * way: a tree of components, and a page per story with every variant. One platform at a time.
 */
export function LibraryPage(props: LibraryPageProps): ReactElement {
  // Another project starts afresh: nothing of this one is kept while it loads.
  return <ProjectLibrary key={props.projectId} {...props} />;
}
