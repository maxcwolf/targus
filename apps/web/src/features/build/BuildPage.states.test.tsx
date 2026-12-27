import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fixture, hash } from '../../test/fixtures.ts';
import { mediaQuery } from '../../test/media.ts';
import { apiState, server } from '../../test/msw.ts';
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

function rowNames(): string[] {
  return [...document.querySelectorAll('.story-link')].map((link) => link.textContent);
}

/** Answers `GET /api/builds/build-12` as a build that is still uploading, until `finish`. */
function uploading(): { finish: () => void; requests: () => number } {
  let done = false;
  let requests = 0;
  server.use(
    http.get('*/api/builds/build-12', () => {
      requests += 1;
      if (done) return undefined;
      return HttpResponse.json({
        build: {
          ...apiState.builds[0],
          status: 'in_progress',
          createdAt: new Date(0).toISOString(),
        },
        summary: { status: 'in_progress', ...noDecisions },
        counts: noCounts,
      });
    }),
  );
  return {
    finish: () => {
      done = true;
    },
    requests: () => requests,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('a build that is still uploading', () => {
  it('says so, and opens on what to review once the results are there', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: 60_000 });
    const upload = uploading();
    const { router } = renderApp('/builds/build-12');

    expect(await screen.findByText('Capturing')).toBeInTheDocument();
    const header = screen.getByRole('heading', { name: /Build 12/ });
    expect(screen.queryByRole('link', { name: 'Show all stories' })).not.toBeInTheDocument();
    expect(router.state.location.search).toEqual({});
    upload.finish();
    act(() => {
      vi.advanceTimersByTime(5_000);
    });

    expect(
      await screen.findByRole('button', { name: '2 Unreviewed', pressed: true }),
    ).toBeInTheDocument();
    expect(rowNames()).toEqual(['Large', 'Primary']);
    expect(header).toBeInTheDocument();
    const after = upload.requests();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(upload.requests()).toBe(after);
  });
});

describe('the filter a build opens on', () => {
  it('is its own when the address has one that is none', async () => {
    renderApp('/builds/build-12?filter=Unreviewed');

    expect(
      await screen.findByRole('button', { name: '2 Unreviewed', pressed: true }),
    ).toBeInTheDocument();
    expect(rowNames()).toEqual(['Large', 'Primary']);
  });

  it('stays when the last change is decided, and says the review is done', async () => {
    const { router } = renderApp('/builds/build-12');
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ filter: 'unreviewed' });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Approve all (2)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: approve 2 changes' }));

    expect(await screen.findByText('All changes reviewed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0 Unreviewed', pressed: true })).toBeInTheDocument();
    expect(rowNames()).toEqual([]);
  });

  it.each([
    ['denied', 'No denied changes'],
    ['skipped', 'No skipped stories'],
    ['error', 'No stories failed to render'],
  ])('says why ?filter=%s is empty', async (filter, title) => {
    renderApp(`/builds/build-12?filter=${filter}`);
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Show all stories' })).toBeInTheDocument();
  });

  it('offers nothing more to show when the build has no stories at all', async () => {
    apiState.snapshots = [];
    renderApp('/builds/build-12?filter=all');
    expect(await screen.findByText('No stories in this build')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /all stories/ })).not.toBeInTheDocument();
  });
});

describe('finding a story', () => {
  const search = (): HTMLElement => screen.getByRole('searchbox', { name: 'Find stories' });

  it('filters the table as one types, and keeps the words in the address', async () => {
    const { router } = renderApp('/builds/build-12?filter=changes');
    await screen.findByRole('link', { name: 'Large' });

    fireEvent.change(search(), { target: { value: 'button' } });
    expect(search()).toHaveValue('button');
    await waitFor(() => {
      expect(rowNames()).toEqual(['Primary']);
    });
    expect(router.state.location.search).toEqual({ filter: 'changes', q: 'button' });
    expect(screen.getByRole('link', { name: 'Primary' })).toHaveAttribute(
      'href',
      '/builds/build-12/snapshots/snap-changed?filter=changes&q=button',
    );

    fireEvent.change(search(), { target: { value: 'nothing' } });
    expect(await screen.findByText('No stories here match “nothing”')).toBeInTheDocument();
    fireEvent.change(search(), { target: { value: '' } });
    fireEvent.blur(search());
    await waitFor(() => {
      expect(rowNames()).toHaveLength(3);
    });
    expect(router.state.location.searchStr).toBe('?filter=changes');
  });

  it('is left behind by the links that are about the whole build', async () => {
    apiState.snapshots.push({ ...fixture('snap-error'), buildId: 'build-12' });
    renderApp('/builds/build-12?filter=all&q=legacy');

    expect(await screen.findByRole('link', { name: 'Verify changes' })).toHaveAttribute(
      'href',
      '/builds/build-12/snapshots/snap-new?filter=unreviewed',
    );
    expect(screen.getByRole('link', { name: '1 snapshot failed to render' })).toHaveAttribute(
      'href',
      '/builds/build-12?filter=error',
    );
  });

  it('is there beside a snapshot, whose neighbours are the matches', async () => {
    renderApp('/builds/build-12/snapshots/snap-changed?filter=all&q=button');
    await screen.findByRole('heading', { name: 'Button : Primary' });

    expect(search()).toHaveValue('button');
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
  });
});

describe('a denied build', () => {
  it('opens on what was denied, which its header leads to as well', async () => {
    apiState.snapshots = apiState.snapshots.map((snapshot) =>
      snapshot.review === 'pending'
        ? { ...snapshot, review: snapshot.id === 'snap-changed' ? 'denied' : 'approved' }
        : snapshot,
    );
    server.use(
      http.get('*/api/builds/build-12', () =>
        HttpResponse.json({
          build: apiState.builds[0],
          summary: { ...noDecisions, status: 'denied', deniedCount: 1 },
          counts: { ...noCounts, unchanged: 1, changed: 2, new: 1 },
        }),
      ),
    );
    renderApp('/builds/build-12');

    expect(
      await screen.findByRole('button', { name: '1 Denied', pressed: true }),
    ).toBeInTheDocument();
    expect(rowNames()).toEqual(['Primary']);
    expect(screen.getByRole('link', { name: '1 change denied' })).toHaveAttribute(
      'href',
      '/builds/build-12?filter=denied',
    );
  });
});

describe('a build on a phone', () => {
  it('folds what it is of away, so that the stories start higher up', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((media) => mediaQuery(media, true));
    renderApp('/builds/build-12');

    const folded = (await screen.findByText('PR #34 · abcdef1')).closest('details');
    expect(folded).not.toHaveAttribute('open');
    expect(folded).toHaveTextContent('Baseline');
    vi.restoreAllMocks();
  });
});

describe('rows', () => {
  it('groups the variants of a story, each with a name of its own', async () => {
    apiState.snapshots.push(
      { ...fixture('snap-changed'), id: 'snap-dark', variant: 'dark' },
      { ...fixture('snap-unchanged'), id: 'snap-body-dark', variant: 'dark', buildId: 'other' },
    );
    renderApp('/builds/build-12');

    const button = await screen.findByRole('rowgroup', { name: 'Button' });
    expect(within(button).getByRole('row', { name: /2 variants/ })).toHaveTextContent('Primary');
    expect(within(button).getByRole('link', { name: 'Primary' })).toHaveTextContent('Default');
    expect(within(button).getByRole('link', { name: 'Primary (Dark)' })).toHaveTextContent('Dark');
    fireEvent.click(within(button).getByRole('button', { name: 'Deny Button / Primary (Dark)' }));
    await waitFor(() => {
      expect(apiState.snapshots.find((s) => s.id === 'snap-dark')?.review).toBe('denied');
    });
    expect(apiState.snapshots.find((s) => s.id === 'snap-changed')?.review).toBe('pending');
  });

  it('decides every variant of a story at once', async () => {
    apiState.snapshots.push({ ...fixture('snap-changed'), id: 'snap-dark', variant: 'dark' });
    renderApp('/builds/build-12?filter=all');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Approve every variant of Button / Primary' }),
    );

    await waitFor(() => {
      const reviews = apiState.snapshots.filter((s) => s.storyId === 'button--primary');
      expect(reviews.map((s) => s.review)).toEqual(['approved', 'approved']);
    });
  });
});

describe('what a row shows', () => {
  it('shows a small lazy picture, the baseline of a story that is gone, or an empty frame', async () => {
    renderApp('/builds/build-12?filter=removed');
    const removed = await screen.findByRole('link', { name: 'legacy--old' });
    const image = removed.querySelector('img');
    expect(image).toHaveAttribute('src', `/api/projects/project-1/images/${hash('8')}/thumbnail`);
    expect(image).toHaveAttribute('loading', 'lazy');
    if (image) fireEvent.error(image);
    expect(removed.querySelector('img')).toBeNull();
  });

  it('shows the capture of a story that has one, not its baseline', async () => {
    renderApp('/builds/build-12?filter=changed');

    const changed = await screen.findByRole('link', { name: 'Primary' });

    expect(changed.querySelector('img')).toHaveAttribute(
      'src',
      `/api/projects/project-1/images/${hash('2')}/thumbnail`,
    );
  });

  it('says why a story failed, was skipped or is suspect', async () => {
    apiState.snapshots = [
      { ...fixture('snap-error'), buildId: 'build-12', error: 'TypeError: items is undefined' },
      { ...fixture('snap-removed'), state: 'skipped', skipReason: 'filter' },
      { ...fixture('snap-new'), blank: true },
      { ...fixture('snap-changed'), skipReason: 'filter' },
    ];
    const errors = renderApp('/builds/build-12');
    expect(await screen.findByText('TypeError: items is undefined')).toBeInTheDocument();
    errors.unmount();
    const skipped = renderApp('/builds/build-12?filter=skipped');
    expect(await screen.findByText(/^Left out of this run/)).toBeInTheDocument();
    skipped.unmount();
    const changes = renderApp('/builds/build-12?filter=changed');
    expect(await screen.findByText(/so shown as an earlier build captured it/)).toBeInTheDocument();
    changes.unmount();
    renderApp('/builds/build-12?filter=new');
    expect(await screen.findByText('The capture is blank')).toBeInTheDocument();
  });

  it('marks a picture that is cut, but not for a list with a fixed height', async () => {
    const story = fixture('snap-new');
    apiState.snapshots = [
      { ...story, id: 'a', variant: 'tall', clipped: { reason: 'limit', hidden: 900 } },
      { ...story, id: 'b', variant: 'modal', clipped: { reason: 'modal', hidden: 48 } },
      { ...story, id: 'c', variant: 'list', clipped: { reason: 'inner', hidden: 920 } },
    ];
    renderApp('/builds/build-12?filter=new');

    expect(await screen.findAllByText('Cut')).toHaveLength(2);
    expect(screen.getAllByText('The picture does not show all of the story')).toHaveLength(2);
  });
});
