import type { CreateProjectResponse } from '@targus/core/browser';
import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { buttonClass } from '../../components/button-class.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { FirstBuildSteps } from './FirstBuildSteps.tsx';
import { OneTimeToken } from './OneTimeToken.tsx';

/** The new project, its token and how to send the first build. */
export function TokenPanel({ created }: { created: CreateProjectResponse }): ReactElement {
  const { project, token } = created;
  return (
    <section className="onboarding">
      <PageTitle parts={[`${project.name} is ready`]} />
      <h1 className="page-title">{project.name} is ready</h1>
      <div className="card onboarding-step">
        <h2>Project token</h2>
        <OneTimeToken token={token} />
      </div>
      <FirstBuildSteps project={project} title="Send the first build" />
      <Link
        to="/projects/$projectId"
        params={{ projectId: project.id }}
        className={buttonClass({ variant: 'primary' })}
      >
        Open the project
      </Link>
    </section>
  );
}
