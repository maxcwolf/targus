import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { prBuild } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

/** Make the baseline of build 12 a build of its own pull request, or of another. */
function comparedWithPullRequest(prNumber: number | null): void {
  apiState.builds = apiState.builds.map((build) =>
    build.id === prBuild.baselineBuildId ? { ...build, prNumber } : build,
  );
}

const notice = 'This build is compared with build 11 of the same pull request';
const saysSo = (_: string, element: Element | null): boolean =>
  element?.tagName === 'DIV' && element.textContent.startsWith(notice);

describe('a build compared with an earlier one of its pull request', () => {
  it('says so, and why', async () => {
    comparedWithPullRequest(prBuild.prNumber);
    renderApp('/builds/build-12');

    expect((await screen.findAllByText(saysSo))[0]).toHaveTextContent(
      'since the commit the branch started from has no build',
    );
  });

  it('says nothing when the baseline is a build of the default branch', async () => {
    renderApp('/builds/build-12');

    await screen.findByRole('link', { name: /^Build 11/ });
    expect(screen.queryAllByText(saysSo)).toEqual([]);
  });
});
