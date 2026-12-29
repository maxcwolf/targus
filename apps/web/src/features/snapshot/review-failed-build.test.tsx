import type { Snapshot } from '@targus/core/browser';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { apiState } from '../../test/msw.ts';
import { setQuarantined } from '../../test/quarantine-api.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

// Builds with stories that failed to render, whose changes wait for a review all the same.

const press = (key: string): void => {
  fireEvent.keyDown(window, { key });
};

function update(id: string, fields: Partial<Snapshot>): void {
  apiState.snapshots = apiState.snapshots.map((s) => (s.id === id ? { ...s, ...fields } : s));
}

async function openSnapshot(path: string): Promise<ReturnType<typeof renderApp>> {
  const app = renderApp(path);
  await screen.findByRole('group', { name: 'Viewer mode' });
  return app;
}

describe('a review opened without a filter', () => {
  it('is of the changes when it opens on one that waits', async () => {
    update('snap-unchanged', { state: 'error', error: 'Boom' });
    // As the notification of a comment links to it.
    const { router } = await openSnapshot('/builds/build-12/snapshots/snap-new?comments=open');
    expect(screen.getByText('1 of 2')).toBeInTheDocument();

    loadImages();
    press('a');
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Button : Primary');
    });
    expect(router.state.location.search).toMatchObject({ filter: 'unreviewed' });
  });

  it('is of the failed stories when it opens on one of those', async () => {
    update('snap-unchanged', { state: 'error', error: 'Boom' });
    await openSnapshot('/builds/build-12/snapshots/snap-unchanged');
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
  });
});

describe('the end of a review of a build that failed', () => {
  it('says that the check still fails, and leads to the stories that do it', async () => {
    update('snap-unchanged', { state: 'error', error: 'Boom' });
    update('snap-new', { review: 'approved' });
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=unreviewed');
    loadImages();
    press('a');

    const failed = await screen.findByRole('link', { name: '1 snapshot failed to render' });
    expect(failed).toHaveAttribute('href', '/builds/build-12?filter=error');
    const done = document.querySelector('.banner-warning');
    expect(done).toHaveTextContent('1 snapshot failed to render, so the check still fails.');
    expect(document.querySelector('.banner-success')).not.toBeInTheDocument();
  });

  it('leaves out a failed story that is quarantined, which holds nothing back', async () => {
    update('snap-unchanged', { state: 'error', error: 'Boom' });
    setQuarantined('snap-unchanged', 'Shows a clock');
    update('snap-new', { review: 'approved' });
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=unreviewed');
    loadImages();
    press('a');

    await screen.findByText('All changes reviewed:');
    expect(screen.queryByText(/failed to render/)).not.toBeInTheDocument();
  });
});
