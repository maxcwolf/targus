import type { ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { CommandBlock } from '../../components/CommandBlock.tsx';
import './onboarding.css';

const findSimulator =
  'UDID=$(xcrun simctl list devices available | grep -m1 "iPhone 16 (" | grep -oE "[0-9A-F-]{36}")';

/** For the CLI to know which branch the baselines come from, which it takes to be `main`. */
function baseBranchFlag(branch: string): string {
  if (branch === 'main') return '';
  // Git allows characters in a branch name that mean something to a shell.
  const quoted = /^[\w./-]+$/.test(branch) ? branch : `'${branch.replaceAll("'", "'\\''")}'`;
  return ` --base-branch ${quoted}`;
}

/** The commands that publish a project's first build, for someone with its token at hand. */
export function FirstBuildSteps(props: {
  readonly project: Pick<ProjectSummary, 'repo' | 'defaultBranch'>;
  readonly title: string;
}): ReactElement {
  const { repo, defaultBranch } = props.project;
  const origin = globalThis.location.origin;
  const baseBranch = baseBranchFlag(defaultBranch);
  return (
    <section className="card onboarding-step" aria-label={props.title}>
      <h2>{props.title}</h2>
      <p>
        In a checkout of <span className="mono">{repo}</span>, on{' '}
        <span className="mono">{defaultBranch}</span>, point the CLI at this server. The second line
        waits for you to paste the project token, and does not show it.
      </p>
      <CommandBlock
        label="the setup"
        command={`export TARGUS_API_URL=${origin}\nread -rs TARGUS_TOKEN && export TARGUS_TOKEN`}
      />
      <p>
        <strong>On-device Storybook.</strong> Capture every story in an iOS simulator, with the
        simulator build of your app that has targus turned on:
      </p>
      <CommandBlock
        label="the iOS run"
        command={`${findSimulator}\nnpx targus run --udid "$UDID" --app build/MyApp.app${baseBranch}`}
      />
      <p>
        <strong>Storybook for the web.</strong> Capture it in Chromium instead. This needs{' '}
        <span className="mono">playwright-core</span> among the project&apos;s dependencies and,
        once, <span className="mono">npx playwright-core install chromium</span>:
      </p>
      <CommandBlock
        label="the web run"
        command={`npx storybook build\nnpx targus run --platform web --storybook storybook-static${baseBranch}`}
      />
      <p className="muted">
        The quickstart in the targus documentation (docs/guide/quickstart.md) shows how to install
        the CLI and build the app. After this, have your CI run it on{' '}
        <span className="mono">{defaultBranch}</span> and on pull requests: each pull request is
        then compared with where it started.
      </p>
    </section>
  );
}
