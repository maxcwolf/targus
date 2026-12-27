import type { ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { CommandBlock } from '../../components/CommandBlock.tsx';
import './onboarding.css';

/** The commands that publish a project's first build, for someone with its token at hand. */
export function FirstBuildSteps(props: {
  readonly project: Pick<ProjectSummary, 'repo' | 'defaultBranch'>;
  readonly title: string;
}): ReactElement {
  const { repo, defaultBranch } = props.project;
  const origin = globalThis.location.origin;
  return (
    <section className="card onboarding-step" aria-label={props.title}>
      <h2>{props.title}</h2>
      <p>
        In a checkout of <span className="mono">{repo}</span>, on{' '}
        <span className="mono">{defaultBranch}</span>, point the CLI at this server. The second line
        waits for you to paste the project token, and does not show it.
      </p>
      <CommandBlock
        label="the address and the token"
        command={`export TARGUS_API_URL=${origin}\nread -rs TARGUS_TOKEN && export TARGUS_TOKEN`}
      />
      <p>
        Set the app up, once. This finds its Storybook, shows every change it wants to make, and
        asks before it makes them:
      </p>
      <CommandBlock label="the setup of the app" command="npx @targus/cli init" />
      <p>
        Build the app for the simulator, then capture and publish every story. With a Storybook for
        the web, build that too: the setup ends with the exact commands.
      </p>
      <CommandBlock
        label="the first run"
        command={'bash scripts/build-ios-sim.sh\nnpx targus run'}
      />
      <p className="muted">
        Something in the way? <span className="mono">npx targus doctor</span> checks everything a
        build needs and names a fix for each problem. The quickstart in the targus documentation
        (docs/guide/quickstart.md) explains the steps.
      </p>
    </section>
  );
}
