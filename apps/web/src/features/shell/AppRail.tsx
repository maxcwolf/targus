import { Link, useRouterState } from '@tanstack/react-router';
import type { ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { useFeature } from '../auth/index.ts';
import { GridIcon, LibraryIcon, ListIcon } from '../../components/icons.tsx';
import './shell.css';

/** The rail section the current path belongs to. Build and snapshot pages count as Builds. */
function railSection(pathname: string): 'projects' | 'builds' | 'library' {
  if (pathname === '/') return 'projects';
  return pathname.endsWith('/library') ? 'library' : 'builds';
}

/** The thin icon rail on the left: Projects, and the current project's Builds and Library. */
export function AppRail({
  project,
}: {
  readonly project: ProjectSummary | undefined;
}): ReactElement {
  const library = useFeature('library');
  const section = useRouterState({ select: (state) => railSection(state.location.pathname) });
  const item = (name: typeof section) => ({
    className: section === name ? 'rail-item active' : 'rail-item',
    // For the pages inside a section; on its first page the router says `page`.
    'aria-current': section === name ? ('true' as const) : undefined,
  });
  return (
    <nav className="rail" aria-label="App">
      <Link to="/" {...item('projects')}>
        <GridIcon />
        <span className="rail-label">Projects</span>
      </Link>
      {project ? (
        <>
          {/* Exact, or the router would also mark it active on the library below it. */}
          <Link
            to="/projects/$projectId"
            params={{ projectId: project.id }}
            activeOptions={{ exact: true }}
            {...item('builds')}
          >
            <ListIcon />
            <span className="rail-label">Builds</span>
          </Link>
          {library ? (
            <Link
              to="/projects/$projectId/library"
              params={{ projectId: project.id }}
              {...item('library')}
            >
              <LibraryIcon />
              <span className="rail-label">Library</span>
            </Link>
          ) : null}
        </>
      ) : null}
    </nav>
  );
}
