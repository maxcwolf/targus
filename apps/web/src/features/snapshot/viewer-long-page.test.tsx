import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiState } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';
import { frame, layOutViewer, level, scrolls, stubDiff } from '../../test/viewer-layout.ts';

// A long page is 390 by 1560 at 100%, which is also its Fit: that goes by the width.
const captureHeight = 4680;

async function open(): Promise<void> {
  apiState.snapshots = apiState.snapshots.map((snapshot) =>
    snapshot.id === 'snap-changed' ? { ...snapshot, width: 1170, height: captureHeight } : snapshot,
  );
  renderApp('/builds/build-12/snapshots/snap-changed?filter=all');
  await screen.findByRole('group', { name: 'Viewer mode' });
}

/** Let the diff image be read. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const change = (): HTMLElement => screen.getByRole('button', { name: 'Go to change' });

beforeEach(() => {
  layOutViewer(captureHeight, 1);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a long page', () => {
  it('opens on its first change when that is further down, on both captures', async () => {
    stubDiff(captureHeight, [300, 3000], [300, 4200]);
    await open();
    expect(scrolls()[0]).toEqual([0, 0]);
    loadImages();
    await settle();

    expect(level()).toBe('fit');
    // The pixel at 3000 is 1000 down the stage; the middle of the frame is 200.
    expect(scrolls().map(([, top]) => top)).toEqual([800, 800]);
    expect(change()).toHaveTextContent('1 of 2');
    expect(document.querySelector('.change-ring')).toHaveStyle({ top: '64.1%' });
  });

  it('opens at its top when something changed there', async () => {
    stubDiff(captureHeight, [300, 600], [300, 3000]);
    await open();
    loadImages();
    await settle();

    expect(scrolls()[0]).toEqual([0, 0]);
    expect(change()).toHaveTextContent('');
  });

  it.each([
    [
      'scrolled',
      () => {
        frame().scrollTop = 40;
        fireEvent.scroll(frame());
      },
    ],
    [
      'zoomed',
      () => {
        fireEvent.keyDown(window, { key: '-' });
      },
    ],
  ])('stays where a reviewer has %s to', async (_what, move) => {
    stubDiff(captureHeight, [300, 3000]);
    await open();
    loadImages();
    move();
    const before = scrolls();
    await settle();

    expect(scrolls()).toEqual(before);
    expect(change()).toHaveTextContent('');
  });
});

describe('go to change on a long page', () => {
  it('shows a change taller than the frame from its top, no smaller than Fit', async () => {
    stubDiff(captureHeight, [0, 600, 1170, 1500]);
    await open();
    loadImages();
    await settle();
    fireEvent.click(change());
    await settle();

    expect(level()).toBe('fit');
    // 600 is 200 down the stage, and there is some room above it.
    expect(scrolls()[0]?.[1]).toBe(200 - 16);
  });
});
