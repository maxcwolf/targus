import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiError, apiState, server } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

const button = (name: string): HTMLElement => screen.getByRole('button', { name });

describe('keyboard focus after a decision in the table', () => {
  it('goes to the same button of the next row, then to the table', async () => {
    renderApp('/builds/build-12');
    await screen.findByRole('link', { name: 'Large' });

    button('Approve Avatar / Large').focus();
    fireEvent.click(button('Approve Avatar / Large'));
    await waitFor(() => {
      expect(button('Approve Button / Primary')).toHaveFocus();
    });
    fireEvent.click(button('Approve Button / Primary'));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Snapshots' })).toHaveFocus();
    });
    expect(screen.getByText('All changes reviewed')).toBeInTheDocument();
  });

  it('goes to the row above from the last one, and stays on a button that stays', async () => {
    const { router } = renderApp('/builds/build-12');
    await screen.findByRole('link', { name: 'Large' });
    button('Deny Button / Primary').focus();
    fireEvent.click(button('Deny Button / Primary'));
    await waitFor(() => {
      expect(button('Deny Avatar / Large')).toHaveFocus();
    });

    await act(() => router.navigate({ to: '.', search: { filter: 'all' } }));
    button('Approve Avatar / Large').focus();
    fireEvent.click(button('Approve Avatar / Large'));
    await waitFor(() => {
      expect(button('Approve Avatar / Large')).toHaveAttribute('aria-pressed', 'true');
    });
    expect(button('Approve Avatar / Large')).toHaveFocus();
    fireEvent.click(button('Approve Avatar / Large'));
    expect(apiState.calls).toHaveLength(2);
  });
});

describe('coming back from a snapshot', () => {
  const scrolled = vi.fn();
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function scroll(
      this: Element,
    ) {
      scrolled(this.id);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    scrolled.mockClear();
  });

  it('returns to the row of the story, with Escape and with the back arrow', async () => {
    const { router } = renderApp('/builds/build-12/snapshots/snap-changed?filter=changes');
    await screen.findByRole('heading', { name: 'Button : Primary' });
    expect(screen.getByRole('link', { name: 'Back to build 12' })).toHaveAttribute(
      'href',
      '/builds/build-12?filter=changes#snap-changed',
    );

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Primary' })).toHaveFocus();
    });
    expect(router.state.location.hash).toBe('snap-changed');
    expect(scrolled).toHaveBeenCalledWith('snap-changed');
  });

  it('returns to the nearest row when the story was decided out of the filter', async () => {
    renderApp('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    await screen.findByRole('heading', { name: 'Avatar : Large' });
    loadImages();
    fireEvent.click(button('Approve'));
    await screen.findByRole('heading', { name: 'Button : Primary' });
    fireEvent.keyDown(window, { key: 'k' });

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Primary' })).toHaveFocus();
    });
  });

  it('ignores a snapshot the build does not have', async () => {
    renderApp('/builds/build-12?filter=all#nope');
    await screen.findByRole('link', { name: 'Primary' });
    expect(document.body).toHaveFocus();
  });
});

const failOnce = (): void => {
  server.use(
    http.post('*/api/builds/:id/review', () => apiError(409, 'conflict', 'busy'), { once: true }),
  );
};
const failures = (): HTMLElement | null =>
  screen.queryByRole('alert', { name: 'Failed decisions' });

describe('a decision that failed', () => {
  it('stays listed when the filter changes, and goes once everything is approved', async () => {
    failOnce();
    renderApp('/builds/build-12');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Button / Primary' }));
    await waitFor(() => {
      expect(failures()).toHaveTextContent('Button / Primary: Approve failed. busy');
    });

    fireEvent.click(button('1 Removed'));
    await screen.findByRole('link', { name: 'legacy--old' });
    expect(failures()).toBeInTheDocument();
    fireEvent.click(button('Approve all (2)'));
    fireEvent.click(button('Confirm: approve 2 changes'));

    await waitFor(() => {
      expect(failures()).not.toBeInTheDocument();
    });
  });

  it('goes when the story is decided again from its row, or is dismissed', async () => {
    failOnce();
    renderApp('/builds/build-12');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Button / Primary' }));
    await screen.findByRole('alert', { name: 'Failed decisions' });
    fireEvent.click(button('Deny Button / Primary'));
    await waitFor(() => {
      expect(failures()).not.toBeInTheDocument();
    });

    failOnce();
    fireEvent.click(button('Approve Avatar / Large'));
    await screen.findByRole('alert', { name: 'Failed decisions' });
    fireEvent.click(button('Dismiss Avatar / Large'));
    await waitFor(() => {
      expect(failures()).not.toBeInTheDocument();
    });
  });

  it('names a component when several of its stories were decided together', async () => {
    const primary = apiState.snapshots.find((s) => s.id === 'snap-changed');
    if (!primary) throw new Error('fixture missing');
    apiState.snapshots.push({ ...primary, id: 'snap-dark', variant: 'dark' });
    failOnce();
    renderApp('/builds/build-12');

    fireEvent.click(await screen.findByRole('button', { name: 'Deny Button' }));

    expect(await screen.findByRole('alert', { name: 'Failed decisions' })).toHaveTextContent(
      'Button (2 snapshots): Deny failed. busy',
    );
  });
});
