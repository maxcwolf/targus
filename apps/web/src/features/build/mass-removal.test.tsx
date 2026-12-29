import type { Snapshot } from '@targus/core/browser';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { fixture, hash } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

/** A build that has one story, changed, of the eight in its baseline. */
function lostMost(): Snapshot[] {
  const gone = Array.from({ length: 7 }, (_, index) => ({
    ...fixture('snap-removed'),
    id: `gone-${String(index)}`,
    storyId: `legacy--${String(index)}`,
    baselineHash: hash('8'),
    review: 'pending' as const,
  }));
  return [fixture('snap-changed'), ...gone];
}

describe('a build that lost most of its stories', () => {
  beforeEach(() => {
    apiState.snapshots = lostMost();
  });

  it('counts its changes the same way everywhere, and its removals apart', async () => {
    renderApp('/builds/build-12');
    await screen.findByRole('button', { name: '1 Changes' });

    expect(screen.getByRole('button', { name: '7 Removed' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '8 Unreviewed' })).toBeInTheDocument();
    expect(document.querySelector('.stats')).toHaveTextContent('1Changes1Snapshots');
    expect(document.querySelector('.info-card')).toHaveTextContent('Snapshots1Changes1');
    expect(
      screen.getByText('1 change and 7 removed snapshots awaiting review'),
    ).toBeInTheDocument();
  });

  it('says why it waits, and what approving it all does', async () => {
    renderApp('/builds/build-12');
    const notice = await screen.findByText('7 of 8 snapshots are missing from this build.');
    expect(notice.parentElement).toHaveTextContent('If the run stopped early, run it again.');

    fireEvent.click(screen.getByRole('button', { name: 'Approve all (8)' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Confirm: approve 1 change and remove 7 snapshots from the baseline',
      }),
    );

    await screen.findByText('All changes approved, 7 removed');
    expect(screen.queryByText(/are missing from this build/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 Changes' })).toBeInTheDocument();
  });

  it('has nothing but removals to confirm when no story changed', async () => {
    apiState.snapshots = lostMost().slice(1);
    renderApp('/builds/build-12');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve all (7)' }));
    expect(
      screen.getByRole('button', { name: 'Confirm: remove 7 snapshots from the baseline' }),
    ).toBeInTheDocument();
  });
});

describe('the end of the review of a build that lost most of its stories', () => {
  it('leads to what was decided, once the last one is', async () => {
    const [changed, ...gone] = lostMost();
    const approved = { review: 'approved', reviewedBy: 'octocat' } as const;
    apiState.snapshots = [
      { ...fixture('snap-changed'), ...changed, ...approved },
      ...gone.map((s, index) => (index === 0 ? s : { ...s, ...approved })),
    ];
    renderApp('/builds/build-12/snapshots/gone-0?filter=unreviewed');
    await screen.findByText(/^This build lost most of the stories/);
    fireEvent.load(await screen.findByRole('img', { name: 'Baseline' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    const link = await screen.findByRole('link', { name: 'Go to build 12' });
    expect(link).toHaveAttribute('href', '/builds/build-12?filter=removed');
    const history = screen.getByRole('region', { name: 'History' });
    await waitFor(() => {
      expect(within(history).getByText('Approved')).toBeInTheDocument();
    });
  });
});
