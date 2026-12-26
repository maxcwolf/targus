import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiState } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

async function openSnapshot(path: string): Promise<ReturnType<typeof renderApp>> {
  const app = renderApp(path);
  await screen.findByRole('group', { name: 'Viewer mode' });
  return app;
}

const heading = (): HTMLElement => screen.getByRole('heading', { level: 1 });
const reviewBadge = (): HTMLElement => screen.getByRole('status', { name: 'Review' });
const press = (key: string): void => {
  fireEvent.keyDown(window, { key });
};

const decideInApi = (id: string, review: 'approved' | 'denied'): void => {
  apiState.snapshots = apiState.snapshots.map((s) => (s.id === id ? { ...s, review } : s));
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('snapshot sidebar', () => {
  it('lists the navigation order grouped by title and highlights the current one', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=all');

    const sidebar = screen.getByRole('navigation', { name: 'Build snapshots' });
    const links = within(sidebar).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Large, unreviewed',
      'Primary, unreviewed, 1.23% changed',
      'Default, approved, 20.00% changed',
      'Body, unchanged',
    ]);
    const current = within(sidebar).getByRole('link', { name: /^Primary,/ });
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current).toHaveClass('current');
    expect(scroll).toHaveBeenCalled();

    fireEvent.click(within(sidebar).getByRole('link', { name: /^Default,/ }));
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Card : Default');
    });
    expect(within(sidebar).getByRole('link', { name: /^Default,/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

describe('keyboard navigation', () => {
  it('moves with j/k and the arrow keys, keeping the filter', async () => {
    const { router } = await openSnapshot('/builds/build-12/snapshots/snap-new?filter=all');
    expect(screen.getByText('1 of 4')).toBeInTheDocument();

    press('j');
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Button : Primary');
    });
    expect(router.state.location.search).toEqual({ filter: 'all' });
    press('ArrowRight');
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Card : Default');
    });
    press('ArrowLeft');
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Button : Primary');
    });
    press('k');
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Avatar : Large');
    });
    press('k');
    expect(heading()).toHaveTextContent('Avatar : Large');
  });
});

describe('keyboard shortcuts', () => {
  it('goes back to the build with Escape', async () => {
    const { router } = await openSnapshot('/builds/build-12/snapshots/snap-new?filter=new');

    press('Escape');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/builds/build-12');
    });
    expect(router.state.location.search).toEqual({ filter: 'new' });
  });

  it('switches modes with 1/2, toggles Diff with 3 and the 1 up image with s', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');

    press('1');
    expect(screen.getByRole('button', { name: '1 up' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('img', { name: 'New' })).toBeInTheDocument();
    press('s');
    expect(screen.getByRole('img', { name: 'Baseline' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'New' })).not.toBeInTheDocument();
    press('s');
    press('3');
    expect(screen.getByRole('button', { name: 'Diff' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('img', { name: 'Diff' })).toBeInTheDocument();
    press('2');
    expect(screen.getByRole('button', { name: '2 up' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('img', { name: 'Baseline' })).toBeInTheDocument();
    press('3');
    expect(screen.queryByRole('img', { name: 'Diff' })).not.toBeInTheDocument();
  });
});

describe('shortcuts with the Diff opacity slider focused', () => {
  it('leaves a focused slider its arrow keys and ignores modified or unknown keys', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=all');
    fireEvent.click(screen.getByRole('button', { name: 'Diff' }));
    const slider = screen.getByRole('slider', { name: 'Diff opacity' });
    slider.focus();

    // Not cancelled: the browser moves the slider instead of the page changing snapshot.
    expect(fireEvent.keyDown(slider, { key: 'ArrowRight' })).toBe(true);
    expect(fireEvent.keyDown(slider, { key: 'ArrowLeft' })).toBe(true);
    fireEvent.keyDown(window, { key: 'a', metaKey: true });
    fireEvent.keyDown(window, { key: 'x' });

    expect(heading()).toHaveTextContent('Button : Primary');
    expect(reviewBadge()).toHaveTextContent('Unreviewed');
    expect(apiState.calls).toEqual([]);
  });

  it('still takes j/k and a/d while a slider has keyboard focus', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=all');
    fireEvent.click(screen.getByRole('button', { name: 'Diff' }));
    loadImages();
    const slider = screen.getByRole('slider', { name: 'Diff opacity' });
    slider.focus();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    });

    fireEvent.keyDown(slider, { key: 'a' });

    expect(await screen.findByText('Approved Button / Primary')).toBeInTheDocument();
    expect(apiState.calls).toEqual(['POST /api/snapshots/snap-changed/review']);
  });
});

describe('shortcuts after the compare slider', () => {
  it('works again straight after the slider is dragged with the mouse', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=all');
    fireEvent.click(screen.getByRole('button', { name: 'Slider' }));
    const slider = screen.getByRole('slider', { name: 'Reveal baseline' });

    // What a browser does for a drag: focus on press, input events, release (maybe elsewhere).
    fireEvent.pointerDown(slider);
    slider.focus();
    fireEvent.change(slider, { target: { value: '20' } });
    fireEvent.pointerUp(document.body);

    expect(slider).not.toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Card : Default');
    });
  });

  it('keeps focus and the arrow keys when reached with the keyboard', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=all');
    fireEvent.click(screen.getByRole('button', { name: 'Slider' }));
    const slider = screen.getByRole('slider', { name: 'Reveal baseline' });
    slider.focus();

    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End', 'PageUp', 'PageDown']) {
      expect(fireEvent.keyDown(slider, { key })).toBe(true);
    }

    expect(slider).toHaveFocus();
    expect(heading()).toHaveTextContent('Button : Primary');
  });
});

describe('auto-advance and toast', () => {
  it('after approving with a in Unreviewed, shows the next snapshot everywhere', async () => {
    const { router } = await openSnapshot('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    loadImages();

    // There before its text: a screen reader may not read out a region that arrives with it.
    const said = screen.getAllByRole('status').find((region) => region.textContent === '');

    press('a');

    await waitFor(() => {
      expect(said).toHaveTextContent('Approved Avatar / Large');
    });
    expect(router.state.location.pathname).toBe('/builds/build-12/snapshots/snap-changed');
    expect(heading()).toHaveTextContent('Button : Primary');
    const sidebar = screen.getByRole('navigation', { name: 'Build snapshots' });
    expect(within(sidebar).getByRole('link', { name: /^Primary,/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Approved, but it keeps its place in this review, so the count goes up and k returns to it.
    // The decision is in its name and its shape, not only in a colour.
    const approved = within(sidebar).getByRole('link', { name: 'Large, approved' });
    expect(approved.querySelector('.dot svg')).toBeInTheDocument();
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
    expect(reviewBadge()).toHaveTextContent('Unreviewed');
    loadImages();
    press('d');
    expect(
      await screen.findByText('Denied Button / Primary. All changes reviewed'),
    ).toBeInTheDocument();
    expect(apiState.calls).toEqual([
      'POST /api/snapshots/snap-new/review',
      'POST /api/snapshots/snap-changed/review',
    ]);
  });
});

describe('a decision key held down', () => {
  it('approves one snapshot, not each one auto-advance brings up', async () => {
    const { router } = await openSnapshot('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    loadImages();

    press('a');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/builds/build-12/snapshots/snap-changed');
    });
    loadImages();
    // The browser's auto-repeat while the key stays down.
    fireEvent.keyDown(window, { key: 'a', repeat: true });
    fireEvent.keyDown(window, { key: 'd', repeat: true });
    // Give a review the repeat started time to reach the API, as it would if it could.
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(reviewBadge()).toHaveTextContent('Unreviewed');
    expect(apiState.calls).toEqual(['POST /api/snapshots/snap-new/review']);
  });
});

describe('auto-advance staying put', () => {
  it('stays put after the last decision, so that it can be reversed', async () => {
    decideInApi('snap-new', 'approved');
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=unreviewed');
    loadImages();

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(await screen.findByText(/^Denied Button \/ Primary/)).toBeInTheDocument();
    expect(reviewBadge()).toHaveTextContent('Denied');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Approve' })).not.toHaveAttribute('aria-disabled');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/^Approved Button \/ Primary/)).toBeInTheDocument();
    expect(reviewBadge()).toHaveTextContent('Approved');
    expect(heading()).toHaveTextContent('Button : Primary');
  });

  it('does not advance outside Unreviewed, and fades the toast after about 2.5 s', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-new?filter=all');
    loadImages();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const toast = await screen.findByText('Approved Avatar / Large');
    expect(heading()).toHaveTextContent('Avatar : Large');
    await waitFor(
      () => {
        expect(toast).not.toBeInTheDocument();
      },
      { timeout: 4000 },
    );
  });
});

describe('slider control', () => {
  it('covers the image with an invisible range input for the split', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');
    fireEvent.click(screen.getByRole('button', { name: 'Slider' }));

    const input = screen.getByRole('slider', { name: 'Reveal baseline' });
    expect(input).toHaveValue('50');
    expect(input).toHaveClass('split-input');
    fireEvent.change(input, { target: { value: '0' } });
    expect(screen.getByRole('img', { name: 'Baseline' }).style.clipPath).toBe('inset(0 100% 0 0)');
    expect(document.querySelector('.split-line')).toHaveStyle({ left: '0%' });
  });
});
