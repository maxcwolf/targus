import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiError, apiState, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

const noCounts = {
  unchanged: 0,
  changed: 0,
  new: 0,
  removed: 0,
  unstable: 0,
  error: 0,
  skipped: 0,
};
const noDecisions = { conclusion: null, pendingCount: 0, deniedCount: 0, errorCount: 0 };

afterEach(() => {
  vi.useRealTimers();
});

const withBuild = (build: object, extra: object = {}): void => {
  server.use(
    http.get('*/api/builds/build-12', () =>
      HttpResponse.json({
        build: { ...apiState.builds[0], ...build },
        summary: { status: 'accepted', ...noDecisions },
        counts: { ...noCounts, new: 3 },
        ...extra,
      }),
    ),
  );
};

describe('the notice of a check that is behind', () => {
  it('says that GitHub is behind, and has the API try again until it is not', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    withBuild({}, { checkOutdated: true });
    renderApp('/builds/build-12');
    const notice = /GitHub does not show the latest state/;
    expect(await screen.findByText(notice)).toBeInTheDocument();

    withBuild({}, { checkOutdated: false });
    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    await waitFor(() => {
      expect(screen.queryByText(notice)).not.toBeInTheDocument();
    });
  });
});

describe('notices about a build', () => {
  it('points to a newer build, also after a decision here', async () => {
    withBuild({}, { newerBuild: { id: 'build-14', number: 14 } });
    renderApp('/builds/build-12');

    expect(await screen.findByRole('link', { name: 'Open build 14' })).toHaveAttribute(
      'href',
      '/builds/build-14',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Button / Primary' }));
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Primary' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Open build 14' })).toBeInTheDocument();
  });

  it('explains the first build', async () => {
    withBuild({ firstBuild: true, baselineBuildId: null });
    renderApp('/builds/build-12');
    expect(
      await screen.findByText('First build: 3 snapshots are now the baseline'),
    ).toBeInTheDocument();
    expect(screen.getByText(/^This is the first build/)).toBeInTheDocument();
  });

  it('says plainly when a pull request had nothing to compare with', async () => {
    withBuild({ baselineBuildId: null, ciUrl: 'https://ci.example.org/jobs/1' });
    renderApp('/builds/build-12');
    expect(await screen.findByText('This build has no baseline')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CI job' })).toHaveAttribute(
      'href',
      'https://ci.example.org/jobs/1',
    );
  });

  it('leaves the baseline out of the card while it cannot be read', async () => {
    server.use(http.get('*/api/builds/build-11', () => apiError(500, 'internal', 'boom')));
    renderApp('/builds/build-12');
    await screen.findByRole('heading', { name: /Build 12/ });
    expect(document.querySelector('.info-card')).toHaveTextContent('Baseline…');
  });
});

describe('the notice about cut stories', () => {
  it('says that tall stories are cut when the app could not be measured, and why', async () => {
    withBuild({ notMeasured: 'update @targus/react-native' });
    renderApp('/builds/build-12');
    const notice = await screen.findByText(/^Stories taller than the screen are cut off/);
    expect(notice.parentElement).toHaveTextContent('the run said: update @targus/react-native.');
  });

  it('links to the guide instead of spelling out the address the terminal shows', async () => {
    withBuild({ notMeasured: 'add withTargus (https://example.org/docs/a-long-address.md#2)' });
    renderApp('/builds/build-12');
    const notice = await screen.findByText(/^Stories taller than the screen are cut off/);
    expect(notice.parentElement).toHaveTextContent('the run said: add withTargus.');
    expect(notice.parentElement).not.toHaveTextContent('https://');
    expect(screen.getByRole('link', { name: 'long screens' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/docs\/guide\/prepare-your-app\.md#long-screens$/),
    );
  });
});
