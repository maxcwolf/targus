import { Link, useRouterState } from '@tanstack/react-router';
import type { ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { useFeature } from '../auth/index.ts';
import { GridIcon, LibraryIcon, ListIcon, SettingsIcon } from '../../components/icons.tsx';
import './shell.css';

type Section = 'projects' | 'builds' | 'library' | 'settings';

/** The rail section the current path belongs to. Build and snapshot pages count as Builds. */
function railSection(pathname: string): Section {
  if (pathname === '/') return 'projects';
  if (pathname.endsWith('/settings')) return 'settings';
  return pathname.endsWith('/library') ? 'library' : 'builds';
}

/** What the link to the section `name` has while `current` is on screen. */
function itemProps(name: Section, current: Section) {
  return {
    className: current === name ? 'rail-item active' : 'rail-item',
    // For the pages inside a section; on its first page the router says `page`.
    'aria-current': current === name ? ('true' as const) : undefined,
  };
}

/** The links to the project's own pages. */
function ProjectItems(props: {
  readonly project: ProjectSummary;
  readonly current: Section;
}): ReactElement {
  const { project, current } = props;
  const library = useFeature('library');
  const params = { projectId: project.id };
  return (
    <>
      {/* Exact, or the router would also mark it active on the pages below it. */}
      <Link
        to="/projects/$projectId"
        params={params}
        activeOptions={{ exact: true }}
        {...itemProps('builds', current)}
      >
        <ListIcon />
        <span className="rail-label">Builds</span>
      </Link>
      {library ? (
        <Link to="/projects/$projectId/library" params={params} {...itemProps('library', current)}>
          <LibraryIcon />
          <span className="rail-label">Library</span>
        </Link>
      ) : null}
      <Link to="/projects/$projectId/settings" params={params} {...itemProps('settings', current)}>
        <SettingsIcon />
        <span className="rail-label">Settings</span>
      </Link>
    </>
  );
}

/** The thin icon rail on the left: Projects, and the current project's own pages. */
export function AppRail({
  project,
}: {
  readonly project: ProjectSummary | undefined;
}): ReactElement {
  const current = useRouterState({ select: (state) => railSection(state.location.pathname) });
  return (
    <nav className="rail" aria-label="App">
      <Link to="/" {...itemProps('projects', current)}>
        <GridIcon />
        <span className="rail-label">Projects</span>
      </Link>
      {project ? <ProjectItems project={project} current={current} /> : null}
    </nav>
  );
}
