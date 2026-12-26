import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiState } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

// jsdom has no layout, so these tests lay the viewer out themselves: frames of 400 by 400, 420
// apart, around a stage of the capture's size at the zoom, moved by the frame's scroll. The
// capture is 1170 by 2340 pixels at a pixel ratio of 3, so 390 by 780 at 100%. Fit is half that.
const frameSize = 400;
const fitScale = 0.5;

const frames = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.frame')];
const frame = (index = 0): HTMLElement => {
  const found = frames()[index];
  if (!found) throw new Error('expected a frame');
  return found;
};
const level = (): string | undefined =>
  document.querySelector<HTMLElement>('.viewer-pane')?.dataset.zoom;
const scrolls = (): number[][] =>
  frames().map(({ scrollLeft, scrollTop }) => [scrollLeft, scrollTop].map(Math.round));

function boxOf(this: Element): DOMRect {
  const own = this.closest<HTMLElement>('.frame');
  if (!own) return new DOMRect();
  const left = frames().indexOf(own) * 420;
  if (this === own) return new DOMRect(left, 0, frameSize, frameSize);
  const scale = level() === 'fit' ? fitScale : Number(level());
  return new DOMRect(left - own.scrollLeft, -own.scrollTop, 390 * scale, 780 * scale);
}

async function openChanged(): Promise<void> {
  apiState.snapshots = apiState.snapshots.map((snapshot) =>
    snapshot.id === 'snap-changed' ? { ...snapshot, width: 1170, height: 2340 } : snapshot,
  );
  renderApp('/builds/build-12/snapshots/snap-changed?filter=all');
  await screen.findByRole('group', { name: 'Viewer mode' });
}

const press = (key: string): void => {
  fireEvent.keyDown(window, { key });
};

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(boxOf);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(840);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(frameSize);
  HTMLElement.prototype.setPointerCapture = (): void => undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('zoom', () => {
  it('steps in and out with + and -, up to 800%, and back to fit with 0', async () => {
    await openChanged();
    const shown = (): string | null | undefined =>
      document.querySelector('.zoom-level')?.textContent;
    expect(shown()).toBe('Fit');

    press('+');
    expect(shown()).toBe('75%');
    press('=');
    expect(shown()).toBe('100%');
    expect(screen.getByRole('button', { name: '100%' })).toHaveAttribute('aria-pressed', 'true');
    for (let step = 0; step < 9; step += 1) press('+');
    expect(shown()).toBe('800%');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(shown()).toBe('600%');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(shown()).toBe('800%');
    for (let step = 0; step < 12; step += 1) press('-');
    expect(shown()).toBe('10%');
    press('0');
    expect(shown()).toBe('Fit');
  });

  it('keeps the middle in the middle, in both captures of 2 up', async () => {
    await openChanged();
    fireEvent.click(screen.getByRole('button', { name: '100%' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(level()).toBe('2');
    const [first] = scrolls();
    expect(scrolls()).toEqual([first, first]);

    // Look at the lower half, at 200%, then at 400%: the same spot is in the middle.
    frame().scrollTop = 800;
    fireEvent.scroll(frame());
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(frame().scrollTop).toBeCloseTo(2 * (800 + 200) - 200);
    press('1');
    expect(frame().scrollTop).toBeCloseTo(1800);
  });
});

describe('the zoom of a snapshot', () => {
  it('starts at fit again on the next snapshot, and back on this one', async () => {
    await openChanged();
    press('+');
    for (const [key, story] of [
      ['j', 'Card : Default'],
      ['k', 'Button : Primary'],
    ] as const) {
      press(key);
      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(story);
      });
      expect(level()).toBe('fit');
    }
  });

  it('gives the arrow keys to a zoomed capture that has focus', async () => {
    await openChanged();
    expect(screen.queryByRole('group', { name: 'Zoomed capture' })).not.toBeInTheDocument();
    press('+');
    const [capture] = screen.getAllByRole('group', { name: 'Zoomed capture' });
    if (!capture) throw new Error('expected a capture');
    capture.focus();
    // Not cancelled, so the browser scrolls; the other shortcuts still work.
    expect(fireEvent.keyDown(capture, { key: 'ArrowRight' })).toBe(true);
    fireEvent.keyDown(capture, { key: '0' });
    expect(level()).toBe('fit');
  });

  it('shows pixels as squares once they are larger than those of the screen', async () => {
    await openChanged();
    for (let step = 0; step < 9; step += 1) press('+');
    expect(document.querySelector('.viewer-pane')).toHaveClass('pixelated');
    press('0');
    expect(document.querySelector('.viewer-pane')).not.toHaveClass('pixelated');
  });
});

describe('the wheel and a trackpad', () => {
  it('zooms around the pointer with Ctrl or Cmd, and leaves plain scrolling alone', async () => {
    await openChanged();
    press('+');
    press('+');
    const at = { clientX: 100, clientY: 300 };
    const spot = (): number => (300 + frame().scrollTop) / Number(level());
    const before = spot();

    expect(fireEvent.wheel(frame(), { ...at, deltaY: -20, ctrlKey: true })).toBe(false);
    expect(Number(level())).toBeCloseTo(1.22, 2);
    expect(spot()).toBeCloseTo(before);
    // One notch of a mouse's wheel is a step too, not a leap.
    fireEvent.wheel(frame(), { ...at, deltaY: 400, metaKey: true });
    expect(Number(level())).toBeCloseTo(0.95, 2);

    expect(fireEvent.wheel(frame(), { ...at, deltaY: -20 })).toBe(true);
    expect(Number(level())).toBeCloseTo(0.95, 2);
  });

  it("follows Safari's own pinch", async () => {
    await openChanged();
    const gesture = (type: string, scale: number): void => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      act(() => {
        frame().dispatchEvent(Object.assign(event, { scale, clientX: 200, clientY: 200 }));
      });
      expect(event.defaultPrevented).toBe(true);
    };
    gesture('gesturestart', 1);
    gesture('gesturechange', 3);
    expect(level()).toBe('1.5');
    gesture('gesturechange', 4);
    expect(level()).toBe('2');
  });
});

describe('panning', () => {
  it('scrolls both captures of 2 up as one', async () => {
    await openChanged();
    frame(1).scrollTop = 120;
    frame(1).scrollLeft = 30;
    fireEvent.scroll(frame(1));
    expect(scrolls()).toEqual([
      [30, 120],
      [30, 120],
    ]);

    // The first one's own event arrives after the second has moved on: it must not pull it back.
    frame(1).scrollTop = 150;
    fireEvent.scroll(frame(0));
    expect(frame(1).scrollTop).toBe(150);
    fireEvent.scroll(frame(1));
    expect(frame(0).scrollTop).toBe(150);
  });

  it('drags with the mouse, not on a control and not with a finger', async () => {
    await openChanged();
    frame().scrollTop = 200;
    const drag = (target: Element, pointerType: string): void => {
      fireEvent.pointerDown(target, { pointerType, button: 0, clientX: 100, clientY: 100 });
      fireEvent.pointerMove(frame(), { pointerType, clientX: 90, clientY: 60 });
      fireEvent.pointerUp(frame(), { pointerType });
      fireEvent.pointerMove(frame(), { pointerType, clientX: 0, clientY: 0 });
    };
    drag(frame(), 'mouse');
    expect(scrolls()[0]).toEqual([10, 240]);
    drag(frame(), 'touch');
    fireEvent.click(screen.getByRole('button', { name: 'Slider' }));
    frame().scrollTop = 240;
    drag(screen.getByRole('slider', { name: 'Reveal baseline' }), 'mouse');
    expect(frame().scrollTop).toBe(240);
  });
});

/** What the browser would read from the diff image: one changed pixel at each place. */
function stubPixels(...changes: readonly (readonly [x: number, y: number])[]): void {
  const data = new Uint8ClampedArray(1170 * 2340 * 4);
  for (const [x, y] of changes) data.set([255, 0, 0, 255], (y * 1170 + x) * 4);
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      naturalWidth = 1170;
      naturalHeight = 2340;
      decode = (): Promise<void> => Promise.resolve();
    },
  );
  let top = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: () => undefined,
    drawImage: (_image: unknown, _x: number, y: number) => {
      top = -y;
    },
    getImageData: (_x: number, _y: number, width: number, rows: number) => ({
      data: data.subarray(top * width * 4, (top + rows) * width * 4),
    }),
  } as unknown as null);
}

describe('go to change', () => {
  it('brings each change to the middle in turn, with a ring around it', async () => {
    stubPixels([300, 600], [900, 1800]);
    const reveal = vi.spyOn(Element.prototype, 'scrollIntoView');
    await openChanged();
    const button = screen.getByRole('button', { name: 'Go to change' });

    fireEvent.click(button);
    await waitFor(() => {
      expect(button).toHaveTextContent('1 of 2');
    });
    expect(level()).toBe('4');
    // At 400% the pixel at 300, 600 is 400 by 800 into the stage; the middle of the frame is 200.
    expect(scrolls()[0]).toEqual([201, 601]);
    expect(scrolls()[1]).toEqual(scrolls()[0]);
    expect(document.querySelector('.change-ring')).toHaveStyle({ left: '25.64%', top: '25.64%' });
    expect(reveal).toHaveBeenLastCalledWith({ block: 'nearest' });

    press('c');
    expect(button).toHaveTextContent('2 of 2');
    expect(scrolls()[0]).toEqual([1001, 2201]);
    press('c');
    expect(button).toHaveTextContent('1 of 2');
  });

  it('says so when the diff image cannot be read', async () => {
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode = (): Promise<void> => Promise.reject(new Error('no such image'));
      },
    );
    await openChanged();
    press('c');
    expect(await screen.findByText('Could not read the diff image')).toBeInTheDocument();
  });

  it('is off for a story with no diff', async () => {
    renderApp('/builds/build-12/snapshots/snap-new?filter=all');
    expect(await screen.findByRole('button', { name: 'Go to change' })).toBeDisabled();
    loadImages();
    press('c');
    expect(document.querySelector('.change-ring')).not.toBeInTheDocument();
  });
});

describe('the ring around a change', () => {
  it('draws the ring anew each time, also when there is only one change', async () => {
    stubPixels([300, 600]);
    await openChanged();
    press('c');
    await screen.findByText('1 of 1');
    const ring = document.querySelector('.change-ring');

    // Only a new element fades again.
    press('c');
    expect(ring).not.toBeInTheDocument();
    expect(document.querySelector('.change-ring')).toBeInTheDocument();
  });
});
