import type { ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { CommandBlock } from '../../components/CommandBlock.tsx';
import { GuideLink } from '../../components/GuideLink.tsx';
import { PublishFromHere } from './PublishFromHere.tsx';
import './onboarding.css';

/** The commands that publish a project's first build, for someone with its token at hand. */
export function FirstBuildSteps(props: {
  readonly project: Pick<ProjectSummary, 'repo' | 'defaultBranch'>;
  readonly title: string;
}): ReactElement {
  const { repo, defaultBranch } = props.project;
  return (
    <section className="card onboarding-step" aria-label={props.title}>
      <h2>{props.title}</h2>
      <p>
        In a checkout of <span className="mono">{repo}</span>, on{' '}
        <span className="mono">{defaultBranch}</span>, point the CLI at this server. The second line
        waits for you to paste the project token, and does not show it.
      </p>
      <PublishFromHere />
      <p>
        Set the app up, once. This finds its Storybook, shows every change it wants to make, and
        asks before it makes them:
      </p>
      <CommandBlock label="the setup of the app" command="npx @targus/cli init" />
      <p>
        Commit and push those changes: a build belongs to a commit, and GitHub shows its check only
        on a commit it has. Build the app for the simulator, then capture and publish every story.
        With a Storybook for the web, build that too: the setup ends with the exact commands.
      </p>
      <CommandBlock
        label="the first run"
        command={'bash scripts/build-ios-sim.sh\nnpx targus run'}
      />
      <p className="muted">
        Something in the way? <span className="mono">npx @targus/cli doctor</span> checks everything
        a build needs and names a fix for each problem. The{' '}
        <GuideLink page="quickstart.md">quickstart</GuideLink> explains the steps.
      </p>
    </section>
  );
}
