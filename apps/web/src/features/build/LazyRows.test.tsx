import type { Snapshot } from '@targus/core/browser';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { initialSnapshots } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

/** Lets the test say when an observed element comes near the window. */
class FakeObserver {
  static readonly all: FakeObserver[] = [];
  readonly targets: Element[] = [];
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeObserver.all.push(this);
  }
  observe(target: Element): void {
    this.targets.push(target);
  }
  disconnect(): void {
    this.targets.length = 0;
  }
  report(isIntersecting: boolean): void {
    this.callback([{ isIntersecting } as IntersectionObserverEntry], this as never);
  }
}

function manyStories(count: number): Snapshot[] {
  const unchanged = initialSnapshots().find((snapshot) => snapshot.id === 'snap-unchanged');
  if (!unchanged) throw new Error('fixture missing');
  return Array.from({ length: count }, (_, index) => {
    const number = String(index).padStart(3, '0');
    return { ...unchanged, id: `s${number}`, storyId: `text--s${number}`, name: `Story ${number}` };
  });
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  apiState.snapshots = manyStories(100);
});
afterEach(() => {
  FakeObserver.all.length = 0;
  vi.unstubAllGlobals();
});

// Not by role: to name every link of so many rows takes jsdom seconds.
const rows = (): number => document.querySelectorAll('.story-row').length;

describe('a long table', () => {
  it('renders the first rows, and the others as they come near', async () => {
    renderApp('/builds/build-12?filter=all');

    await waitFor(() => {
      expect(rows()).toBe(40);
    });
    const [second] = FakeObserver.all;
    act(() => {
      second?.report(false);
    });
    expect(rows()).toBe(40);
    act(() => {
      second?.report(true);
    });
    expect(rows()).toBe(80);
    expect(second?.targets).toEqual([]);
  });

  it('renders the row one comes back to, wherever it is', async () => {
    renderApp('/builds/build-12?filter=all#s095');

    await waitFor(() => {
      expect(document.querySelector('#s095 .story-link')).toHaveFocus();
    });
    expect(document.querySelector('#s050')).toBeNull();
  });

  it('sends a decision on more stories than one request takes in parts', async () => {
    apiState.snapshots = manyStories(501).map((s) => ({
      ...s,
      state: 'changed',
      review: 'pending',
    }));
    renderApp('/builds/build-12');
    await waitFor(() => {
      expect(rows()).toBe(40);
    });

    const approve = document.querySelector('.group-row [data-decision="approve-several"]');
    if (approve) fireEvent.click(approve);

    await waitFor(() => {
      expect(rows()).toBe(0);
    });
    expect(apiState.calls).toHaveLength(2);
  });
});
