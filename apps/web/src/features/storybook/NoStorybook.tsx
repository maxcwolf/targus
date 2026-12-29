import type { ReactElement } from 'react';

import { CommandBlock } from '../../components/CommandBlock.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { GuideLink } from '../../components/GuideLink.tsx';

/** What to do to see the stories live, for a project that has not published a Storybook. */
export function NoStorybook({ branch }: { readonly branch: string | undefined }): ReactElement {
  return (
    <EmptyState title="Try this story live">
      <p>
        No Storybook is published for{' '}
        {branch === undefined ? 'this commit' : <span className="mono">{branch}</span>} yet. Build
        your web Storybook in CI and publish it, and its stories open here with their controls:
      </p>
      <div className="storybook-commands">
        <CommandBlock label="the commands" command={'npx storybook build\nnpx targus publish'} />
      </div>
      <p>
        A React Native app needs a web Storybook beside the on-device one. The{' '}
        <GuideLink page="published-storybook.md">guide to published Storybooks</GuideLink> shows how
        to add it, and has the CI job.
      </p>
    </EmptyState>
  );
}
