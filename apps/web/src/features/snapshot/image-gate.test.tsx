import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { hash } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

// jsdom never loads an image, so these tests fire `load` and `error` by hand.

const img = (digit: string): string => `/api/images/${hash(digit)}`;
const heading = (): HTMLElement => screen.getByRole('heading', { level: 1 });
const image = (name: string): HTMLElement => screen.getByRole('img', { name });
const approve = (): HTMLElement => screen.getByRole('button', { name: 'Approve' });
const deny = (): HTMLElement => screen.getByRole('button', { name: 'Deny' });
/** The buttons stay in the tab order while they wait, so they are never `disabled`. */
const blocked = (button: HTMLElement): boolean => button.getAttribute('aria-disabled') === 'true';
const press = (key: string): void => {
  fireEvent.keyDown(window, { key });
};

async function openSnapshot(path: string): Promise<void> {
  renderApp(path);
  await screen.findByRole('group', { name: 'Viewer mode' });
}

describe('snapshot images', () => {
  it('show a placeholder until they load', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');

    expect(image('New')).toHaveClass('snapshot-image', 'is-loading');
    fireEvent.load(image('New'));
    expect(image('New')).toHaveClass('is-loaded');
    expect(image('New')).not.toHaveClass('is-loading');
  });

  it('are new elements on the next snapshot, never the previous one’s pixels', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-new?filter=all');
    loadImages();
    const previous = image('New');
    expect(previous).toHaveAttribute('src', img('1'));

    press('j');
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Button : Primary');
    });

    expect(previous).not.toBeInTheDocument();
    expect(image('New')).not.toBe(previous);
    expect(image('New')).toHaveAttribute('src', img('2'));
    expect(image('New')).toHaveClass('is-loading');
  });

  it('say so when one fails to load, instead of looking like an empty capture', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');

    fireEvent.error(image('New'));
    // The first failure is tried again at once, without a word.
    fireEvent.error(image('New'));
    fireEvent.load(image('Baseline'));

    expect(image('Could not load this image: New')).toHaveTextContent(
      /^Could not load this image$/,
    );
    expect(screen.queryByRole('img', { name: 'New' })).not.toBeInTheDocument();
    expect(blocked(approve())).toBe(true);
    expect(blocked(deny())).toBe(true);
  });
});

describe('a diff that fails to load', () => {
  it('says so in plain sight, not tinted, dimmed or see-through like a diff', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');
    loadImages();
    fireEvent.error(image('Diff'));
    fireEvent.error(image('Diff'));

    const message = image('Could not load this image: Diff').parentElement;
    expect(message).toHaveClass('image-error', 'layer');
    expect(message).not.toHaveClass('diff-layer');
    expect(message?.style.opacity).toBe('');
    expect(blocked(approve())).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.load(image('Diff'));
    expect(image('Diff')).toHaveClass('diff-layer');
    expect(blocked(approve())).toBe(false);
  });
});

describe('a new capture and its diff that both fail to load', () => {
  it('ask to try again once, and one press brings both back', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');
    fireEvent.load(image('Baseline'));
    for (const name of ['Diff', 'Diff', 'New', 'New']) fireEvent.error(image(name));

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.load(image('New'));
    expect(blocked(approve())).toBe(true);
    fireEvent.load(image('Diff'));

    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(blocked(approve())).toBe(false);
  });
});

describe('review waits for the images on screen', () => {
  it('keeps Approve, Deny and a/d unavailable until both captures have loaded', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');
    fireEvent.click(screen.getByRole('button', { name: 'Diff' }));

    expect(blocked(approve())).toBe(true);
    expect(blocked(deny())).toBe(true);
    press('a');
    press('d');
    fireEvent.load(image('Baseline'));
    expect(blocked(approve())).toBe(true);
    press('a');
    expect(apiState.calls).toEqual([]);

    fireEvent.load(image('New'));
    expect(blocked(approve())).toBe(false);
    expect(blocked(deny())).toBe(false);
  });

  it('waits for the diff while it is laid over the new capture', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');
    fireEvent.load(image('Baseline'));
    fireEvent.load(image('New'));
    expect(blocked(approve())).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Diff' }));
    expect(blocked(approve())).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Diff' }));
    expect(blocked(approve())).toBe(true);
    fireEvent.load(image('Diff'));
    expect(blocked(approve())).toBe(false);
  });

  it('waits only for the new capture in 1 up, and for both in the slider', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');
    fireEvent.click(screen.getByRole('button', { name: 'Diff' }));
    fireEvent.click(screen.getByRole('button', { name: '1 up' }));
    fireEvent.load(image('New'));
    expect(blocked(approve())).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Slider' }));
    expect(blocked(approve())).toBe(true);
    fireEvent.load(image('Baseline'));
    expect(blocked(approve())).toBe(false);
  });

  it('never opens on the baseline alone', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');
    fireEvent.click(screen.getByRole('button', { name: '1 up' }));
    press('s');
    fireEvent.load(image('Baseline'));

    expect(blocked(approve())).toBe(true);
    press('a');
    expect(apiState.calls).toEqual([]);
  });
});

describe('review after moving to the next snapshot', () => {
  it('closes again on the next snapshot until its images load, then takes a', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-new?filter=all');
    // A new story has no baseline: its one capture is all there is to see.
    fireEvent.load(image('New'));
    expect(blocked(approve())).toBe(false);

    press('j');
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Button : Primary');
    });

    expect(blocked(approve())).toBe(true);
    press('a');
    expect(apiState.calls).toEqual([]);
    loadImages();
    press('a');
    expect(await screen.findByText('Approved Button / Primary')).toBeInTheDocument();
    expect(apiState.calls).toEqual(['POST /api/snapshots/snap-changed/review']);
  });
});

describe('the slider with an image that did not load', () => {
  it('shows the two side by side, where the button can be reached', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed');
    fireEvent.click(screen.getByRole('button', { name: 'Slider' }));
    fireEvent.error(image('New'));
    fireEvent.error(image('New'));

    expect(screen.getByText('The slider needs both images to have loaded.')).toBeInTheDocument();
    // Drawn anew, it is asked for anew; that fails too.
    fireEvent.error(image('New'));
    fireEvent.error(image('New'));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    loadImages();
    expect(screen.getByRole('slider', { name: 'Reveal baseline' })).toBeInTheDocument();
  });
});
