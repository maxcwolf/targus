import {
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  retainSearchParams,
  type RouterHistory,
} from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { useFeature } from '../features/auth/index.ts';
import { BuildPage, type FilterSearch, validateFilterSearch } from '../features/build/index.ts';
import { NotFound, RouteCrash } from '../features/errors/index.ts';
import {
  FullStorybookPage,
  LibraryPage,
  librarySearchParams,
  validateLibrarySearch,
} from '../features/library/index.ts';
import {
  NewProjectPage,
  validateNewProjectSearch,
  validateSetupSearch,
} from '../features/onboarding/index.ts';
import { SettingsPage } from '../features/project-settings/index.ts';
import { BuildsPage, ProjectsPage } from '../features/projects/index.ts';
import { QuarantinePage } from '../features/quarantine/index.ts';
import {
  SnapshotPage,
  type SnapshotSearch,
  validateSnapshotSearch,
} from '../features/snapshot/index.ts';
import { knownSearch } from './known-search.ts';
import { plainSearch } from './plain-search.ts';
import { RootLayout } from './RootLayout.tsx';

// Route components here only read params and search; the pages live in features/.
const rootRoute = createRootRoute({
  component: RootLayout,
  notFoundComponent: () => <NotFound />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: ProjectsPage,
});

const newProjectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/new',
  validateSearch: knownSearch(['installation'], validateNewProjectSearch),
  component: function NewProjectRoute(): ReactElement {
    const { installation } = newProjectRoute.useSearch();
    if (!useFeature('selfServeProjects')) return <NotFound />;
    return <NewProjectPage installation={installation} />;
  },
});

// Where GitHub sends someone who has just installed the App (its "Setup URL").
const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  validateSearch: validateSetupSearch,
  beforeLoad: ({ search }) => {
    // TanStack Router redirects by throwing.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw redirect({ to: '/new', search: validateNewProjectSearch(search), replace: true });
  },
});

const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId',
  component: function ProjectRoute(): ReactElement {
    const { projectId } = projectRoute.useParams();
    return <BuildsPage projectId={projectId} />;
  },
});

const validateLibrary = knownSearch(librarySearchParams, validateLibrarySearch);

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/library',
  validateSearch: validateLibrary,
  component: function LibraryRoute(): ReactElement {
    const { projectId } = libraryRoute.useParams();
    const search = libraryRoute.useSearch();
    // A feature that is off has no page, like any other unknown path (ADR 0048).
    if (!useFeature('library')) return <NotFound />;
    return <LibraryPage projectId={projectId} search={search} />;
  },
});

const storybookRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/storybook',
  validateSearch: validateLibrary,
  component: function StorybookRoute(): ReactElement {
    const { projectId } = storybookRoute.useParams();
    const search = storybookRoute.useSearch();
    if (!useFeature('publishedStorybook')) return <NotFound />;
    return <FullStorybookPage projectId={projectId} search={search} />;
  },
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/settings',
  component: function SettingsRoute(): ReactElement {
    const { projectId } = settingsRoute.useParams();
    // Keyed, so nothing typed for one project is ever saved to another.
    return <SettingsPage key={projectId} projectId={projectId} />;
  },
});

const quarantineRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/quarantine',
  component: function QuarantineRoute(): ReactElement {
    const { projectId } = quarantineRoute.useParams();
    return <QuarantinePage key={projectId} projectId={projectId} />;
  },
});

/** A search for stories stays on while moving between a build and its snapshots. */
const keepQuery = { middlewares: [retainSearchParams<FilterSearch>(['q'])] };

const buildRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/builds/$buildId',
  validateSearch: knownSearch(['filter', 'q'], validateFilterSearch),
  search: keepQuery,
  component: function BuildRoute(): ReactElement {
    const { buildId } = buildRoute.useParams();
    const { filter } = buildRoute.useSearch();
    return <BuildPage buildId={buildId} filter={filter} />;
  },
});

const snapshotRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/builds/$buildId/snapshots/$snapshotId',
  validateSearch: knownSearch(['filter', 'q', 'comments'], validateSnapshotSearch),
  // The comments stay open, too, from one snapshot to the next.
  search: { middlewares: [retainSearchParams<SnapshotSearch>(['q', 'comments'])] },
  component: function SnapshotRoute(): ReactElement {
    const { buildId, snapshotId } = snapshotRoute.useParams();
    const { filter, comments } = snapshotRoute.useSearch();
    return (
      <SnapshotPage
        buildId={buildId}
        snapshotId={snapshotId}
        filter={filter}
        commentsOpen={comments === 'open'}
      />
    );
  },
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  newProjectRoute,
  setupRoute,
  projectRoute,
  libraryRoute,
  storybookRoute,
  settingsRoute,
  quarantineRoute,
  buildRoute,
  snapshotRoute,
]);

/**
 * The app's router. Tests pass a memory history; the browser uses the default. A route that
 * throws while rendering shows `RouteCrash` in its place; the layout above it stays.
 */
export function createAppRouter(history?: RouterHistory) {
  const options = {
    routeTree,
    defaultErrorComponent: RouteCrash,
    // The router's own way to an address's `#<id>` would put it under the bar that stays on top.
    defaultHashScrollIntoView: { block: 'center' },
    ...plainSearch,
  } as const;
  return history ? createRouter({ ...options, history }) : createRouter(options);
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
