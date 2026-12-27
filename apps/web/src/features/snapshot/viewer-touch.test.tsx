import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mediaQuery } from '../../test/media.ts';
import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

const frame = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('.frame');
  if (!found) throw new Error('expected a frame');
  return found;
};
const shown = (): string =>
  screen.getByRole('button', { name: 'New' }).getAttribute('aria-pressed') === 'true'
    ? 'New'
    : 'Baseline';
const finger = (x: number, y: number) => ({
  identifier: 0,
  target: frame(),
  clientX: x,
  clientY: y,
});

/** One finger down at 200, 200, and up again `x` and `y` further. */
function touch(x = 0, y = 0, target: Element = frame()): void {
  fireEvent.touchStart(target, { touches: [finger(200, 200)] });
  fireEvent.touchEnd(target, { touches: [], changedTouches: [finger(200 + x, 200 + y)] });
}

/** The page as a phone opens it. */
async function openOnPhone(id: string): Promise<void> {
  vi.spyOn(window, 'matchMedia').mockImplementation((media) => mediaQuery(media, true));
  renderApp(`/builds/build-12/snapshots/${id}?filter=all`);
  await screen.findByRole('group', { name: 'Viewer mode' });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a finger on the capture, on a phone', () => {
  it('opens in 1 up, and a tap switches between the baseline and the new capture', async () => {
    await openOnPhone('snap-changed');
    expect(screen.getByRole('button', { name: '1 up' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Tap the image to switch')).toBeInTheDocument();

    touch();
    expect(shown()).toBe('Baseline');
    expect(screen.getByRole('img', { name: 'Baseline' })).toBeVisible();
    touch(3, -4);
    expect(shown()).toBe('New');
  });

  it('swipes to the capture on that side, and scrolls as ever', async () => {
    await openOnPhone('snap-changed');
    touch(80, 10);
    expect(shown()).toBe('Baseline');
    touch(80);
    expect(shown()).toBe('Baseline');
    touch(-80);
    expect(shown()).toBe('New');
    touch(5, 120);
    touch(60, 50);
    touch(20);
    expect(shown()).toBe('New');
  });

  it('pans instead of swiping while there is more to the side', async () => {
    await openOnPhone('snap-changed');
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900);
    touch(80);
    expect(shown()).toBe('New');
  });
});

describe('the variants of a story, on a phone', () => {
  it('scroll to the one on screen', async () => {
    const [first] = apiState.snapshots.filter(({ id }) => id === 'snap-changed');
    if (!first) throw new Error('expected a snapshot');
    apiState.snapshots.push({ ...first, id: 'snap-dark', variant: 'dark' });
    const at = (left: number, width: number) => DOMRect.fromRect({ x: left, width });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.matches('.variant-links')) return at(0, 100);
      return this.matches('.variant-link[aria-current]') ? at(300, 40) : at(0, 0);
    });
    await openOnPhone('snap-dark');

    expect(screen.getByRole('navigation', { name: 'Variants' }).scrollLeft).toBe(270);
  });
});

describe('a touch that is not for switching', () => {
  it('leaves a long press to the browser, and a control to itself', async () => {
    await openOnPhone('snap-changed');
    const down = new Event('touchstart', { bubbles: true });
    const up = new Event('touchend', { bubbles: true });
    Object.defineProperties(down, {
      touches: { value: [finger(1, 1)] },
      timeStamp: { value: 1000 },
    });
    Object.defineProperties(up, {
      changedTouches: { value: [finger(1, 1)] },
      touches: { value: [] },
      timeStamp: { value: 1800 },
    });
    fireEvent(frame(), down);
    fireEvent(frame(), up);
    expect(shown()).toBe('New');

    for (let attempt = 0; attempt < 2; attempt += 1) {
      fireEvent.error(screen.getByRole('img', { name: 'New' }));
    }
    touch(0, 0, screen.getByRole('button', { name: 'Try again' }));
    expect(shown()).toBe('New');
  });

  it('has nothing to switch to in 2 up or without a baseline', async () => {
    await openOnPhone('snap-new');
    expect(screen.queryByText('Tap the image to switch')).not.toBeInTheDocument();
    touch();
    expect(shown()).toBe('New');
    fireEvent.click(screen.getByRole('button', { name: '2 up' }));
    touch();
    fireEvent.click(screen.getByRole('button', { name: '1 up' }));
    expect(shown()).toBe('New');
  });
});

describe('two fingers', () => {
  it('zoom the capture by as much as they spread, until one is lifted', async () => {
    await openOnPhone('snap-changed');
    const zoom = (): number =>
      Number(document.querySelector<HTMLElement>('.viewer-pane')?.dataset.zoom);
    const two = (gap: number) => ({ touches: [finger(200, 200), finger(200 + gap, 200)] });

    expect(fireEvent.touchStart(frame(), two(100))).toBe(false);
    expect(fireEvent.touchMove(frame(), two(250))).toBe(false);
    expect(zoom()).toBe(2.5);
    fireEvent.touchMove(frame(), two(50));
    expect(zoom()).toBe(0.5);
    fireEvent.touchEnd(frame(), {
      touches: [finger(200, 200)],
      changedTouches: [finger(250, 200)],
    });
    fireEvent.touchMove(frame(), two(300));
    expect(zoom()).toBe(0.5);
    // Neither lifted finger was a tap.
    fireEvent.touchEnd(frame(), { touches: [], changedTouches: [finger(200, 200)] });
    expect(shown()).toBe('New');
  });
});
