import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';

import { apiError, apiState, server } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

const heading = (): HTMLElement => screen.getByRole('heading', { level: 1 });
const undo = (): HTMLElement => screen.getByRole('button', { name: /^Undo/ });
const press = (key: string): void => {
  fireEvent.keyDown(window, { key });
};
const reviewOf = (id: string): string | undefined =>
  apiState.snapshots.find((snapshot) => snapshot.id === id)?.review;

async function openSnapshot(path: string): Promise<void> {
  renderApp(path);
  await screen.findByRole('group', { name: 'Viewer mode' });
}

describe('undo on a snapshot', () => {
  it('takes back the decision of the story on screen', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-approved?filter=all');
    expect(undo()).toHaveAccessibleName('Undo the review of Card / Default');

    fireEvent.click(undo());

    expect(await screen.findByText('Card / Default is unreviewed again')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Review' })).toHaveTextContent('Unreviewed');
    expect(reviewOf('snap-approved')).toBe('pending');
    expect(undo()).toHaveAttribute('aria-disabled', 'true');
  });

  it('goes back to the last decision after the review moved on', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    loadImages();
    press('a');
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Button : Primary');
    });
    expect(undo()).toHaveAccessibleName('Undo the review of Avatar / Large');

    press('u');

    expect(await screen.findByText('Avatar / Large is unreviewed again')).toBeInTheDocument();
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Avatar : Large');
    });
    expect([reviewOf('snap-new'), reviewOf('snap-changed')]).toEqual(['pending', 'pending']);
  });

  it('has nothing to do before the first decision, and says so', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-new?filter=unreviewed');

    press('u');

    expect(await screen.findByText('No decision to undo')).toBeInTheDocument();
    expect(apiState.calls).toEqual([]);
  });

  it('is listed when it fails, and the decision stays', async () => {
    server.use(
      http.post('*/api/snapshots/:snapshotId/review', () => apiError(409, 'conflict', 'try again')),
    );
    await openSnapshot('/builds/build-12/snapshots/snap-approved?filter=all');

    press('u');

    expect(await screen.findByRole('alert', { name: 'Failed decisions' })).toHaveTextContent(
      'Card / Default: Undo failed. try again',
    );
    expect(screen.getByRole('status', { name: 'Review' })).toHaveTextContent('Approved');
  });
});
