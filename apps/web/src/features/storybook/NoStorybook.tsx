import type { ReactElement } from 'react';

import { EmptyState } from '../../components/EmptyState.tsx';

/** What to do to see the stories live, for a project that has not published a Storybook. */
export function NoStorybook({ branch }: { readonly branch: string | undefined }): ReactElement {
  return (
    <EmptyState title="Try this story live">
      <p>
        No Storybook is published for{' '}
        {branch === undefined ? 'this commit' : <span className="mono">{branch}</span>} yet. Build
        your web Storybook in CI and publish it, and its stories open here with their controls:
      </p>
      <pre className="storybook-command">
        storybook build{'\n'}targus publish --storybook ./storybook-static
      </pre>
    </EmptyState>
  );
}
