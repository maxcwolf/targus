import type { Surface, SurfaceRequest } from '@targus/core';

import { encodeRgbaPng, type Rgba } from './solid-png.fake.ts';
import { SurfaceError } from './surface-error.ts';

const window = { width: 10, height: 300 };
/** Pixels in a point of the fake phone, and its screen. */
export const pixelRatio = 2;
export const screen = { width: 20, height: 600 };

const black: Rgba = [0, 0, 0, 255];
const white: Rgba = [255, 255, 255, 255];

/** The colour of a row of the story: unlike that of any row near it. */
export function rowColor(row: number): Rgba {
  return [(row * row * 37) % 240, (row * row * 59) % 240, (row * 7) % 240, 255];
}

/** What a story hides at a height, on top of the defaults of one that shows all it has. */
export type Hides = Partial<Pick<Surface, 'lists' | 'below' | 'above' | 'modal'>>;

/**
 * Test-only: a phone with an app that lays a story out as `hides` says, and draws rows that can be
 * told apart, under a status bar and over a home indicator that stay where they are.
 */
export class TallApp {
  /** Every request, and `shot` for every screenshot. */
  readonly log: (SurfaceRequest | 'shot')[] = [];
  /** So many of the next screenshots still show the story where it was before. */
  late = 0;
  /** Why the app cannot measure the story, by the number of the request. */
  fails: (request: SurfaceRequest, count: number) => SurfaceError | null = () => null;
  /** Once the story is moved up further than this, the app no longer answers. */
  hangsPast = Infinity;
  /** The app is gone: its channel rejects whatever it is asked. */
  isGone = false;
  /** The colour of a row, by the number of the screenshot. */
  color: (row: number, shot: number) => Rgba = rowColor;
  /** The size of the app's window, when it is not the whole screen. */
  window = window;
  private now: SurfaceRequest = { height: null, offset: 0 };
  private before = this.now;
  private isHung = false;
  private requests = 0;
  private shots = 0;

  constructor(
    /** How many points of story there are. */
    private readonly content: number,
    private readonly hides: (height: number) => Hides,
  ) {}

  /** The heights that were asked for, the container's own as null, without repeats in a row. */
  get heights(): (number | null)[] {
    const heights = this.log.flatMap((entry) => (entry === 'shot' ? [] : [entry.height]));
    return heights.filter((height, at) => height !== heights[at - 1]);
  }

  get shotCount(): number {
    return this.shots;
  }

  /** The app is started again, and shows the story where it belongs. */
  start(): void {
    this.isHung = false;
    this.now = { height: null, offset: 0 };
  }

  surface = (_storyId: string, request: SurfaceRequest): Promise<Surface> => {
    this.requests += 1;
    this.log.push(request);
    if (this.isGone) return Promise.reject(new Error('the app closed its connection'));
    const failure = this.fails(request, this.requests);
    if (failure !== null) return Promise.reject(failure);
    if (this.isHung) return Promise.reject(new SurfaceError('the app did not answer', 'silence'));
    this.before = this.now;
    this.now = request;
    this.isHung = request.offset > this.hangsPast;
    const height = request.height ?? window.height;
    return Promise.resolve({
      window: this.window,
      container: { y: 0, width: this.window.width, height },
      lists: [],
      below: 0,
      above: 0,
      modal: null,
      ...this.hides(height),
    });
  };

  screenshot = (): Promise<Uint8Array> => {
    this.shots += 1;
    this.log.push('shot');
    const { offset } = this.late > 0 ? this.before : this.now;
    this.late = Math.max(0, this.late - 1);
    const shot = this.shots;
    const colorAt = (y: number): Rgba => {
      if (y < 40 || y >= screen.height - 20) return black;
      const row = y + Math.round(offset * pixelRatio);
      return row < this.content * pixelRatio ? this.color(row, shot) : white;
    };
    return Promise.resolve(encodeRgbaPng(screen.width, screen.height, (_x, y) => colorAt(y)));
  };
}

/** A plain story of so many points: it ends where it ends, and nothing in it scrolls. */
export const plainStory = (content: number): TallApp =>
  new TallApp(content, (height) => ({ below: Math.max(0, content - height) }));
