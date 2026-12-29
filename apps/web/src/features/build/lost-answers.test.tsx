import { fireEvent, screen, waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { apiError, apiState, server } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

const nothing = { conclusion: null, deniedCount: 0, errorCount: 0 };
const noCounts = { unchanged: 0, new: 0, removed: 0, unstable: 0, error: 0, skipped: 0 };

/** As if the reviewer had, whatever becomes of the answer. */
function approved(id: string): void {
  const review = { review: 'approved', reviewedBy: 'octocat' } as const;
  apiState.snapshots = apiState.snapshots.map((s) => (s.id === id ? { ...s, ...review } : s));
}

describe('a decision whose answer was lost', () => {
  it('is shown as made on the page of its snapshot, without a word of failure', async () => {
    server.use(
      http.post('*/api/snapshots/snap-changed/review', () => {
        approved('snap-changed');
        return HttpResponse.error();
      }),
    );
    renderApp('/builds/build-12/snapshots/snap-changed?filter=all');
    await screen.findByRole('status', { name: 'Review' });
    loadImages();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'Review' })).toHaveTextContent('Approved');
    });
    expect(screen.queryByText('Decisions not saved.')).not.toBeInTheDocument();
  });

  it('is listed as failed as long as the build does not have it', async () => {
    server.use(
      http.post('*/api/snapshots/snap-changed/review', () => apiError(500, 'internal', 'busy')),
    );
    renderApp('/builds/build-12/snapshots/snap-changed?filter=all');
    await screen.findByRole('status', { name: 'Review' });
    loadImages();
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    expect(await screen.findByText('Decisions not saved.')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Review' })).toHaveTextContent('Unreviewed');
  });
});

describe('a decision in the table', () => {
  it('shows with its answer, before the snapshots have been read again', async () => {
    renderApp('/builds/build-12?filter=all');
    await screen.findByRole('button', { name: '2 Unreviewed' });
    server.use(
      http.get('*/api/builds/build-12/snapshots', async () => {
        await delay('infinite');
        return undefined;
      }),
    );
    const approve = screen.getByRole('button', { name: 'Approve Avatar / Large' });
    fireEvent.click(approve);

    await waitFor(() => {
      expect(approve).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getByRole('button', { name: '1 Unreviewed' })).toBeInTheDocument();
    expect(approve).not.toHaveAttribute('aria-busy', 'true');
  });
});

describe('two quick decisions', () => {
  it('end on what the API has, also when their answers arrive in the wrong order', async () => {
    let release = (): void => undefined;
    const second = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answerNow = (pendingCount: number) =>
      HttpResponse.json({
        build: apiState.builds[0],
        summary: { ...nothing, status: 'pending', pendingCount },
        counts: { ...noCounts, changed: 3 },
        decidedCount: 1,
      });
    let asked = 0;
    server.use(
      http.post('*/api/builds/build-12/review', async () => {
        asked += 1;
        if (asked === 1) {
          approved('snap-new');
          // Its answer says that one is left, and arrives last.
          await second;
          return answerNow(1);
        }
        approved('snap-changed');
        return answerNow(0);
      }),
    );
    renderApp('/builds/build-12?filter=all');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Avatar / Large' }));
    await waitFor(() => {
      expect(asked).toBe(1);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Approve Button / Primary' }));
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    release();

    expect(await screen.findByText('All changes approved, 1 removed')).toBeInTheDocument();
  });
});
