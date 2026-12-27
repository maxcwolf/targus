import { vi } from 'vitest';

// jsdom has no layout, so the viewer's tests lay it out themselves: frames of 400 by 400, 420
// apart, around a stage of the capture's size at the zoom, moved by the frame's scroll. A capture
// is 1170 pixels wide at a pixel ratio of 3, so 390 at 100%.
const frameSize = 400;
const width = 1170;
const pixelRatio = 3;

const frames = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.frame')];

export const frame = (index = 0): HTMLElement => {
  const found = frames()[index];
  if (!found) throw new Error('expected a frame');
  return found;
};

export const level = (): string | undefined =>
  document.querySelector<HTMLElement>('.viewer-pane')?.dataset.zoom;

/** How far each frame is scrolled, to the right and down. */
export const scrolls = (): number[][] =>
  frames().map(({ scrollLeft, scrollTop }) => [scrollLeft, scrollTop].map(Math.round));

/** Lay a capture of so many pixels out, whose Fit is `fitScale`. */
export function layOutViewer(captureHeight: number, fitScale: number): void {
  function boxOf(this: Element): DOMRect {
    const own = this.closest<HTMLElement>('.frame');
    if (!own) return new DOMRect();
    const left = frames().indexOf(own) * 420;
    if (this === own) return new DOMRect(left, 0, frameSize, frameSize);
    const scale = (level() === 'fit' ? fitScale : Number(level())) / pixelRatio;
    const [x, y] = [left - own.scrollLeft, -own.scrollTop];
    return new DOMRect(x, y, width * scale, captureHeight * scale);
  }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(boxOf);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(840);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(frameSize);
  HTMLElement.prototype.setPointerCapture = (): void => undefined;
}

type Change = readonly [x: number, y: number, width?: number, height?: number];

/** What the browser reads from the diff image: these changes, of one pixel unless they say more. */
export function stubDiff(captureHeight: number, ...changes: readonly Change[]): void {
  const data = new Uint8ClampedArray(width * captureHeight * 4);
  for (const [left, top, across = 1, down = 1] of changes) {
    for (let y = top; y < top + down; y += 1) {
      for (let x = left; x < left + across; x += 1) data.set([255, 0, 0, 255], (y * width + x) * 4);
    }
  }
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      naturalWidth = width;
      naturalHeight = captureHeight;
      decode = (): Promise<void> => Promise.resolve();
    },
  );
  let start = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: () => undefined,
    drawImage: (_image: unknown, _x: number, y: number) => {
      start = -y;
    },
    getImageData: (_x: number, _y: number, across: number, rows: number) => ({
      data: data.subarray(start * across * 4, (start + rows) * across * 4),
    }),
  } as unknown as null);
}
