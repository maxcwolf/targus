import type { BuildSibling } from '@targus/core/browser';
import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiState, server } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

const sibling = (overrides: Partial<BuildSibling>): BuildSibling => ({
  ...{ id: 'build-13', number: 13, platform: 'ios', target: 'ipad' },
  ...{ device: 'iPad mini (A17 Pro)', status: 'pending', pendingCount: 3 },
  ...overrides,
});

const noCounts = {
  unchanged: 0,
  changed: 0,
  new: 0,
  removed: 0,
  unstable: 0,
  error: 0,
  skipped: 0,
};

/** Build 12, with these other builds of its commit. */
function withSiblings(siblings: readonly BuildSibling[]): void {
  server.use(
    http.get('*/api/builds/build-12', () =>
      HttpResponse.json({
        build: apiState.builds[0],
        summary: {
          status: 'accepted',
          conclusion: null,
          pendingCount: 0,
          deniedCount: 0,
          errorCount: 0,
        },
        counts: { ...noCounts, new: 3 },
        siblings,
      }),
    ),
  );
}

const row = () => screen.findByRole('navigation', { name: 'Other builds of this commit' });

afterEach(() => {
  vi.useRealTimers();
});

describe('the other builds of a commit', () => {
  it('are a link each, that says how it stands', async () => {
    withSiblings([
      sibling({
        id: 'build-10',
        target: 'se',
        device: 'iPhone SE',
        status: 'accepted',
        pendingCount: 0,
      }),
      sibling({}),
      sibling({ id: 'build-14', platform: 'web', target: '', status: 'failed', pendingCount: 2 }),
    ]);
    renderApp('/builds/build-12');

    const links = within(await row()).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      'iPhone SE · approved',
      'iPad mini (A17 Pro) · 3 to review',
      'Web · failed, 2 to review',
    ]);
    expect(links[0]).toHaveAttribute('href', '/builds/build-10');
  });

  it('have their target too when the device is the same', async () => {
    const device = apiState.builds[0]?.device ?? '';
    withSiblings([
      sibling({ id: 'build-10', target: 'dark', device, status: 'passed', pendingCount: 0 }),
    ]);
    renderApp('/builds/build-12');

    expect(await row()).toHaveTextContent(`${device} dark · passed`);
  });

  it('take no room when there are none', async () => {
    withSiblings([]);
    renderApp('/builds/build-12');

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Build 12');
    expect(screen.queryByRole('navigation', { name: 'Other builds of this commit' })).toBeNull();
  });

  it('are read again while one of them is still being captured', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    withSiblings([sibling({ status: 'in_progress', pendingCount: 0 })]);
    renderApp('/builds/build-12');
    expect(await row()).toHaveTextContent('iPad mini (A17 Pro) · in progress');

    withSiblings([sibling({})]);
    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    await waitFor(async () => {
      expect(await row()).toHaveTextContent('iPad mini (A17 Pro) · 3 to review');
    });
  });
});

describe('the link to another build', () => {
  it('leads to the changes that wait, also where stories that failed would come first', async () => {
    withSiblings([sibling({ status: 'failed' })]);
    renderApp('/builds/build-12');

    const link = within(await row()).getByRole('link', { name: /failed, 3 to review/ });
    expect(link).toHaveAttribute('href', '/builds/build-13?filter=unreviewed');
  });
});

describe('the end of a review', () => {
  it('leads to the next device that waits for one', async () => {
    apiState.snapshots = apiState.snapshots.map((snapshot) =>
      snapshot.id === 'snap-new' ? snapshot : { ...snapshot, review: 'approved' },
    );
    // One story of the next one fails too, which does not take its changes away.
    withSiblings([
      sibling({ id: 'build-10', device: 'iPhone SE', status: 'passed', pendingCount: 0 }),
      sibling({ status: 'failed' }),
    ]);
    renderApp('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    await screen.findByRole('group', { name: 'Viewer mode' });
    loadImages();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    });

    const next = await screen.findByRole('link', {
      name: 'iPad mini (A17 Pro), 3 to review',
    });
    expect(next).toHaveAttribute('href', '/builds/build-13?filter=unreviewed');
  });
});
