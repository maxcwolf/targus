import type { Build } from '@targus/core/browser';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

/** Changes build 12 of the API. */
function withBuild(fields: Partial<Build>): void {
  apiState.builds = apiState.builds.map((build) =>
    build.id === 'build-12' ? { ...build, ...fields } : build,
  );
}

describe('an old build whose unchanged stories were deleted', () => {
  it('says that they are not kept, so the table is not taken for all of it', async () => {
    withBuild({ prunedAt: '2026-11-02T12:00:00.000Z' });
    renderApp('/builds/build-12');

    const notice = await screen.findByText('This build is old');
    expect(notice.parentElement).toHaveTextContent(/its unchanged stories \(\d+\) are no longer/);
  });

  it('has an empty table when nothing changed in it', async () => {
    withBuild({ prunedAt: '2026-11-02T12:00:00.000Z' });
    apiState.snapshots = [];
    renderApp('/builds/build-12');

    expect(await screen.findByText('Nothing changed in this build')).toBeInTheDocument();
  });

  it('is not said of any other build', async () => {
    renderApp('/builds/build-12');

    await screen.findByRole('heading', { name: /Build 12/ });
    expect(screen.queryByText('This build is old')).not.toBeInTheDocument();
  });
});

describe('a build whose run died', () => {
  it('says that its results never came, and to run the job again', async () => {
    withBuild({ status: 'failed', abandonedAt: '2026-11-02T12:00:00.000Z' });
    apiState.snapshots = [];
    renderApp('/builds/build-12');

    expect(await screen.findByText(/sent no results for two hours/)).toBeInTheDocument();
    expect(screen.queryByText('No stories in this build')).not.toBeInTheDocument();
  });
});
