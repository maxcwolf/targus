import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { GetLibraryResponse, ProjectSummary } from '@targus/core/browser';
import { type ReactElement, useState } from 'react';

import { getLibrary, queryKeys } from '../../api-client/index.ts';
import { useAnnounce } from '../../components/Announcer.tsx';
import { Banner } from '../../components/Banner.tsx';
import { storyLabel } from '../../components/format.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { SidebarLayout } from '../../components/SidebarLayout.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ErrorView, NotFound, RefetchNotice } from '../errors/index.ts';
import { useProjects } from '../projects/index.ts';
import type { LibraryPlace } from './LibraryLink.tsx';
import { LibraryOverview, LibraryTitle, NoCaptures } from './LibraryOverview.tsx';
import { LibrarySidebar } from './LibrarySidebar.tsx';
import { entryTitle, type LibrarySearch } from './stories.ts';
import { StoryPage } from './StoryPage.tsx';
import { type CanvasSettings, useCanvasSettings } from './useCanvasSettings.ts';
import { type LibraryStories, storiesOf, useLibraryStories } from './useLibraryStories.ts';
import { useOpenNodes } from './useOpenNodes.ts';
import './library.css';

export interface LibraryPageProps {
  readonly projectId: string;
  readonly search: LibrarySearch;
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

interface LibraryContentProps {
  readonly view: LibraryView;
  readonly query: string;
  readonly onQuery: (query: string) => void;
}

/** Says why a link to the Storybook itself shows something else. */
function MissingStorybook({ stories }: { readonly stories: LibraryStories }): ReactElement | null {
  const { published, branch } = stories;
  if (published.status === 'error') {
    return (
      <Banner tone="error" role="status">
        Could not load the published Storybook: {published.error.message}
      </Banner>
    );
  }
  if (published.status !== 'none') return null;
  return (
    <Banner role="status">
      No Storybook is published for <span className="mono">{branch}</span>.
    </Banner>
  );
}

function LibraryMain(props: {
  readonly view: LibraryView;
  readonly stories: LibraryStories;
  readonly settings: CanvasSettings;
  readonly storiesButton: ReactElement;
}): ReactElement {
  const { view, stories, ...rest } = props;
  const { project, library, place, story } = view;
  const { selected, published, branch, count, tree, firstLive } = stories;
  if (selected) {
    return (
      <StoryPage
        {...{ place, project, published, branch }}
        {...selected}
        {...rest}
        build={library.build}
        anyCapture={library.stories[0]}
        platforms={library.platforms}
        entries={stories.steps}
      />
    );
  }
  return (
    <LibraryOverview
      {...{ place, project, library, count, tree, firstLive }}
      missing={story}
      storiesButton={props.storiesButton}
    />
  );
}

/** Whether the page has to wait for the Storybook: what the address names may only be in there. */
function mustWait({ library, place, story }: LibraryView, stories: LibraryStories): boolean {
  if (stories.published.status !== 'loading') return false;
  if (library.build === null) return true;
  return stories.selected === undefined && (story !== undefined || place.view === 'interactive');
}

function LibraryContent({ view, query, onQuery }: LibraryContentProps): ReactElement {
  const { project, library, place, story } = view;
  const stories = useLibraryStories(project, library, { place, story, query });
  const settings = useCanvasSettings();
  const { published, selected, tree, webOnly } = stories;
  useAnnounce(query, `${storyLabel(storiesOf([...tree, ...webOnly]).length)} found`);
  const openNodes = useOpenNodes(selected?.entry);
  if (mustWait(view, stories)) return <Skeleton label="Loading library…" variant="viewer" />;
  const notices = (
    <>
      <PageTitle parts={[selected && entryTitle(selected.entry), 'Library', project.name]} />
      <RefetchNotice error={view.refetchError} />
      {place.view === 'interactive' && !selected ? <MissingStorybook stories={stories} /> : null}
    </>
  );
  if (library.build === null && published.status !== 'ready') {
    return (
      <section className="library-empty">
        {notices}
        <LibraryTitle place={place} library={library} story={story} />
        <NoCaptures project={project} library={library} />
      </section>
    );
  }
  const currentId = selected?.entry.storyId;
  const sidebar = (
    <LibrarySidebar {...{ place, tree, webOnly, currentId, openNodes, query, onQuery }} />
  );
  return (
    <SidebarLayout label="Stories" sidebar={sidebar}>
      {(storiesButton) => (
        <section className={view.stale ? 'library-main stale' : 'library-main'}>
          {notices}
          <LibraryMain {...{ view, stories, settings, storiesButton }} />
        </section>
      )}
    </SidebarLayout>
  );
}

function ProjectLibrary({ projectId, search }: LibraryPageProps): ReactElement {
  const { story, ...rest } = search;
  const { platform } = rest;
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
    place: { projectId, ...rest },
    story,
    refetchError: library.error ?? projects.error,
    stale: library.isPlaceholderData,
  };
  return <LibraryContent view={page} query={query} onQuery={onQuery} />;
}

/**
 * `/projects/$projectId/library`: the project's Storybook. An on-device Storybook cannot be hosted
 * on the web, but the accepted captures of its stories can be browsed the same way: a tree of
 * components, and a page per story with every variant. One platform at a time. Beside them the
 * stories run live, once the project publishes its web Storybook (ADR 0052).
 */
export function LibraryPage(props: LibraryPageProps): ReactElement {
  // Another project starts afresh: nothing of this one is kept while it loads.
  return <ProjectLibrary key={props.projectId} {...props} />;
}
