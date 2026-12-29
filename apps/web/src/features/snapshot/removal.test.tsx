import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

// A build that lost most of its stories waits for somebody to confirm the removals (ADR 0056).

describe('a removal that waits for a reviewer', () => {
  it('is told from a change in the list of what to review', async () => {
    apiState.snapshots = apiState.snapshots.map((snapshot) =>
      snapshot.id === 'snap-removed' ? { ...snapshot, review: 'pending' } : snapshot,
    );
    renderApp('/builds/build-12?filter=unreviewed');

    expect(await screen.findAllByText('Removed: this build does not have it')).toHaveLength(1);
  });

  it('is explained, and can be approved once the baseline has been seen', async () => {
    apiState.snapshots = apiState.snapshots.map((snapshot) =>
      snapshot.id === 'snap-removed' ? { ...snapshot, review: 'pending' } : snapshot,
    );
    renderApp('/builds/build-12/snapshots/snap-removed?filter=removed');

    expect(await screen.findByText(/lost most of the stories of its baseline/)).toBeInTheDocument();
    const approve = screen.getByRole('button', { name: 'Approve' });
    expect(approve).toHaveAttribute('aria-disabled', 'true');
    fireEvent.load(screen.getByRole('img', { name: 'Baseline' }));
    await waitFor(() => {
      expect(approve).not.toHaveAttribute('aria-disabled', 'true');
    });
    fireEvent.click(approve);

    await waitFor(() => {
      expect(apiState.calls).toEqual(['POST /api/snapshots/snap-removed/review']);
    });
  });
});
