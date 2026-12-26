import type { CreateProjectResponse } from '@targus/core/browser';
import { Link } from '@tanstack/react-router';
import { type ReactElement, useState } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { buttonClass } from '../../components/button-class.ts';
import { CopyButton } from '../../components/CopyButton.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { PageTitle } from '../../components/PageTitle.tsx';
import { FirstBuildSteps } from './FirstBuildSteps.tsx';
import { type Leaving, useLeaveGuard } from './useLeaveGuard.ts';

function LeaveDialog({ leave, stay }: Leaving): ReactElement {
  return (
    <Dialog title="Leave without the token?" onClose={stay}>
      <p>
        You have not copied the project token yet. It is shown only this once, so it is gone when
        you leave this page.
      </p>
      <div className="dialog-actions">
        <Button variant="primary" onClick={stay}>
          Stay
        </Button>
        <Button onClick={leave}>Leave without it</Button>
      </div>
    </Dialog>
  );
}

/** The new project and its token. The token is not stored readable anywhere, so this is it. */
export function TokenPanel({ created }: { created: CreateProjectResponse }): ReactElement {
  const { project, token } = created;
  const [copied, setCopied] = useState(false);
  const leaving = useLeaveGuard(!copied);
  const onCopied = (): void => {
    setCopied(true);
  };
  return (
    <section className="onboarding">
      <PageTitle parts={[`${project.name} is ready`]} />
      <h1 className="page-title">{project.name} is ready</h1>
      <div className="card onboarding-step">
        <h2>Project token</h2>
        <Banner
          action={<CopyButton text={token} label="Copy the project token" onCopied={onCopied} />}
        >
          Copy it now: it is shown only this once. Store it as the secret <code>TARGUS_TOKEN</code>{' '}
          in your CI.
        </Banner>
        <pre className="token" aria-label="Project token" onCopy={onCopied}>
          {token}
        </pre>
      </div>
      <FirstBuildSteps project={project} title="Send the first build" />
      <Link
        to="/projects/$projectId"
        params={{ projectId: project.id }}
        className={buttonClass({ variant: 'primary' })}
      >
        Open the project
      </Link>
      {leaving ? <LeaveDialog {...leaving} /> : null}
    </section>
  );
}
