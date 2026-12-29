import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { buttonClass } from '../../components/button-class.ts';
import { EmptyState } from '../../components/EmptyState.tsx';
import { IncompleteNotice } from '../../components/IncompleteNotice.tsx';
import { PageTitle } from '../../components/PageTitle.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { useFeature } from '../auth/index.ts';
import { ErrorView, RefetchNotice } from '../errors/index.ts';
import { useProjects } from './useProjects.ts';
import './projects.css';

function NoProjects({ selfServe }: { readonly selfServe: boolean }): ReactElement {
  return (
    <EmptyState title="No projects yet">
      <p>
        {selfServe
          ? 'Choose New project to add a repository.'
          : 'A maintainer creates them with the admin API.'}
      </p>
    </EmptyState>
  );
}

/** `/`: every project the reviewer can see, as cards. Never auto-redirects. */
export function ProjectsPage(): ReactElement | null {
  const projects = useProjects();
  const selfServe = useFeature('selfServeProjects');
  if (projects.isPending) return <Skeleton label="Loading projects…" rows={3} />;
  // Only a failed first load replaces the page; a failed refetch keeps the list on screen.
  if (projects.isLoadingError) return <ErrorView error={projects.error} />;

  const { projects: list, incomplete } = projects.data;
  return (
    <section>
      <PageTitle parts={['Projects']} />
      <RefetchNotice error={projects.error} />
      {incomplete ? (
        <IncompleteNotice
          what="projects"
          onRetry={() => {
            void projects.refetch();
          }}
        />
      ) : null}
      <div className="page-head">
        <h1 className="page-title">Projects</h1>
        {selfServe ? (
          <Link to="/new" className={buttonClass({ variant: 'primary' })}>
            New project
          </Link>
        ) : null}
      </div>
      {list.length === 0 ? (
        <NoProjects selfServe={selfServe} />
      ) : (
        <ul className="project-grid">
          {list.map((project) => (
            <li key={project.id} className="card project-card">
              <Link
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                className="project-name stretched-link"
              >
                {project.name}
              </Link>
              <span className="mono muted">{project.repo}</span>
              <span className="lighter">{project.githubOrg}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
