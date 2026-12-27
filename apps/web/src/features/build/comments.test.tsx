import { emptyTally } from '@targus/core/browser';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { queryKeys } from '../../api-client/index.ts';
import { comment, storeThread } from '../../test/comments-api.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

const names = (): (string | null)[] =>
  [...document.querySelectorAll('.story-link')].map((link) => link.textContent);

beforeEach(() => {
  apiState.features = { ...apiState.features, comments: true };
  storeThread('snap-changed', [comment('a'), comment('b')]);
  storeThread('snap-approved', [comment('c')], {
    resolvedAt: '2026-11-03T12:00:00Z',
    resolvedBy: 'octocat',
  });
});

describe('comments on the build page', () => {
  it('are counted on the row of their story, which leads to them', async () => {
    renderApp('/builds/build-12?filter=all');

    const open = await screen.findByRole('link', {
      name: '2 comments, 1 unresolved on Button / Primary',
    });
    expect(open).toHaveAttribute(
      'href',
      '/builds/build-12/snapshots/snap-changed?filter=all&comments=open',
    );
    expect(screen.getByRole('link', { name: '1 comment on Card / Default' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /comment.* on Avatar/ })).toBeNull();
  });

  it('filter the stories, and the stories a review steps through', async () => {
    renderApp('/builds/build-12?filter=all');

    fireEvent.click(await screen.findByRole('button', { name: '1 Unresolved' }));

    await waitFor(() => {
      expect(names()).toEqual(['Primary']);
    });
    fireEvent.click(screen.getByRole('link', { name: 'Primary' }));
    const list = await screen.findByRole('navigation', { name: 'Build snapshots' });
    expect(within(list).getAllByRole('link')).toHaveLength(1);
  });

  it('pick the stories of a snapshot page that is opened by its address', async () => {
    renderApp('/builds/build-12/snapshots/snap-new?filter=unresolved');

    const list = await screen.findByRole('navigation', { name: 'Build snapshots' });

    expect(within(list).getAllByRole('link')).toHaveLength(2);
  });
});

describe('comments that are not there', () => {
  it('hold up nothing when they cannot be counted', async () => {
    server.use(
      http.get('*/api/builds/:id/comments', () => apiError(500, 'internal', 'no database')),
    );
    renderApp('/builds/build-12?filter=all');

    expect(await screen.findByText(/may be out of date: no database/)).toBeInTheDocument();
    expect(names()).toContain('Primary');
  });

  it('are waited for under their own filter', async () => {
    const never = new Promise<undefined>(() => undefined);
    server.use(http.get('*/api/builds/:id/comments', () => never));
    renderApp('/builds/build-12?filter=unresolved');

    expect(await screen.findByText('Loading snapshots…')).toBeInTheDocument();
    expect(screen.queryByText('No unresolved comments')).toBeNull();
  });

  it('are not said to be none under their own filter when they cannot be counted', async () => {
    server.use(
      http.get('*/api/builds/:id/comments', () => apiError(500, 'internal', 'no database')),
    );
    renderApp('/builds/build-12?filter=unresolved');

    expect(await screen.findByText(/^Could not count the comments/)).toBeInTheDocument();
    expect(screen.queryByText('No unresolved comments')).toBeNull();
    server.resetHandlers();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(names()).toEqual(['Primary']);
    });
  });

  it('are not there while the feature is off', async () => {
    apiState.features = { ...apiState.features, comments: false };
    renderApp('/builds/build-12?filter=unresolved');

    expect(await screen.findByText('No unresolved comments')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Show all stories' }));
    await waitFor(() => {
      expect(names()).toContain('Primary');
    });
    expect(document.querySelector('.comment-count')).toBeNull();
    expect(screen.queryByRole('button', { name: /unresolved/ })).toBeNull();
  });
});

describe('the counts of a build', () => {
  it('are read when it has finished uploading, with its stories', async () => {
    const uploading = (status: 'in_progress' | 'pending'): void => {
      apiState.builds = apiState.builds.map((build) =>
        build.id === 'build-12' ? { ...build, status } : build,
      );
    };
    uploading('in_progress');
    // The API answers this for a build that has no snapshots yet.
    server.use(
      http.get('*/api/builds/:id/comments', () =>
        apiState.builds[0]?.status === 'in_progress'
          ? HttpResponse.json({ snapshots: [] })
          : undefined,
      ),
      http.get('*/api/builds/build-12', () => {
        const [build] = apiState.builds;
        const summary = { pendingCount: 0, deniedCount: 0, errorCount: 0 };
        return build?.status === 'in_progress'
          ? HttpResponse.json({
              build,
              summary: { ...summary, status: 'in_progress', conclusion: null },
              counts: emptyTally.counts,
            })
          : undefined;
      }),
    );
    const { queryClient } = renderApp('/builds/build-12?filter=all');
    await screen.findByText('Capturing');

    uploading('pending');
    await act(() => queryClient.invalidateQueries({ queryKey: queryKeys.build('build-12') }));

    expect(
      await screen.findByRole('link', { name: '2 comments, 1 unresolved on Button / Primary' }),
    ).toBeInTheDocument();
  });
});

describe('a decision on the page of a snapshot', () => {
  it('does not count the comments again without a reason, which changes none', async () => {
    let asked = 0;
    server.use(
      http.get('*/api/builds/:id/comments', () => {
        asked += 1;
        return undefined;
      }),
    );
    renderApp('/builds/build-12/snapshots/snap-new?filter=all');
    await screen.findByRole('group', { name: 'Viewer mode' });
    loadImages();
    fireEvent.keyDown(window, { key: 'd' });
    await screen.findByText('Denied Avatar / Large');
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'Review' })).toHaveTextContent('Denied');
    });
    expect(asked).toBe(1);
  });
});

describe('the end of a review', () => {
  it('says that comments are still unresolved', async () => {
    renderApp('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    await screen.findByRole('group', { name: 'Viewer mode' });
    for (const story of ['Button : Primary', 'Button : Primary']) {
      loadImages();
      fireEvent.keyDown(window, { key: 'a' });
      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(story);
      });
    }

    const link = await screen.findByRole('link', { name: '1 snapshot has unresolved comments' });

    expect(link).toHaveAttribute('href', '/builds/build-12?filter=unresolved');
  });
});
