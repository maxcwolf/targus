import type { CommentAccess, ProjectSettings } from '@targus/core/browser';
import { type ReactElement, useId } from 'react';

import { Switch } from '../../components/Switch.tsx';
import { ActionError } from '../errors/index.ts';
import { useCommentAccess } from './useNotifications.ts';
import { useSaveSettings } from './useSettings.ts';

/** What is to know about comments, or to do before targus can write any. */
function textOf(status: CommentAccess, { repo, githubOrg }: ProjectSettings): string {
  const permission = '“Pull requests: read and write”';
  const texts: Readonly<Record<CommentAccess, string>> = {
    ready:
      'targus comments the first time a build finds something, and keeps that one comment up to date.',
    not_configured: 'This targus server has no GitHub App, so it cannot comment on pull requests.',
    no_access: `The targus GitHub App is suspended or cannot see ${repo}. Give it access to the repository on GitHub.`,
    not_accepted: `The targus GitHub App may not comment on pull requests yet. An owner of ${githubOrg} has to accept its new permission on GitHub: ${permission}. Checks keep working until then.`,
    not_requested: `This server’s GitHub App does not ask for permission to comment. Whoever runs the server has to add ${permission} to the App. Checks keep working until then.`,
    unknown:
      'GitHub did not answer, so we could not check whether targus may comment. Try again later.',
  };
  return texts[status];
}

export interface PullRequestCommentsProps {
  readonly project: ProjectSettings;
  readonly readOnly: boolean;
}

/** Whether targus may comment, which GitHub is asked for while the rest can be used already. */
function Access({ project }: Pick<PullRequestCommentsProps, 'project'>): ReactElement {
  const { data, error } = useCommentAccess(project.id);
  if (data === undefined && error === null) {
    return <>Asking GitHub whether targus may comment…</>;
  }
  const { status, settingsUrl } = data ?? { status: 'unknown', settingsUrl: null };
  return (
    <>
      {textOf(status, project)}{' '}
      {settingsUrl === null ? null : <a href={settingsUrl}>Open on GitHub</a>}
    </>
  );
}

/** Turns the comment on pull requests on and off, and says what is still missing for it. */
export function PullRequestComments(props: PullRequestCommentsProps): ReactElement {
  const { project, readOnly } = props;
  const { data: access } = useCommentAccess(project.id);
  const save = useSaveSettings(project.id);
  const id = useId();
  const { prComments } = save.isPending ? { ...project, ...save.variables } : project;
  // One that is on can be turned off whatever the server can do.
  const cannot = access?.status === 'not_configured' && !project.prComments;
  return (
    <section className="settings-group" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Pull requests</h3>
      <div className="setting-switch">
        <Switch
          id={id}
          checked={prComments === true}
          disabled={readOnly || cannot}
          aria-describedby={`${id}-about`}
          onChange={(checked) => {
            if (!save.isPending) save.mutate({ prComments: checked });
          }}
        />
        <label htmlFor={id}>Comment on pull requests</label>
      </div>
      <p id={`${id}-about`} className="muted">
        <Access project={project} />
      </p>
      <ActionError what="Could not save the setting" error={save.error} />
    </section>
  );
}
