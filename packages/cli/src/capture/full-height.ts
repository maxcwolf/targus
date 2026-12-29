import {
  clippedBy,
  fitHeight,
  hiddenOn,
  looksTheSame,
  maxImageBytes,
  type Clipped,
  type DeviceDriver,
  type StorybookChannel,
  type Surface,
  type SurfaceRequest,
  type TilePlan,
} from '@targus/core';

import { AppHungError } from './app-hung-error.ts';
import { readPngSize, type PngSize } from './png.ts';
import type { Picture, PictureFacts } from './settle.ts';
import { SurfaceError } from './surface-error.ts';
import { planTall, shootTall } from './tall-screenshot.ts';

/** The tallest image, and the most pixels in one: a browser holds several of them (ADR 0071). */
const maxHeightPixels = 16_384;
const maxPixels = 16_777_216;

/** Less than a point is not content, but a rounding of the layout. */
const leastHidden = 1;
/** What adding fractions of a point up may leave. */
const summingError = 0.01;

/**
 * A virtual list renders a batch of rows every 50 ms, so a height is measured until two answers
 * further apart than that agree.
 */
const batchGapMs = 60;
const maxBatches = 50;

export interface FullHeightDeps {
  /** Rejects with a `SurfaceError` when the app cannot. */
  readonly surface: NonNullable<StorybookChannel['surface']>;
  readonly driver: Pick<DeviceDriver, 'screenshot'>;
  readonly sleep: (ms: number) => Promise<void>;
  /** Told, with every story, why no story of the app can be measured or grown. */
  readonly onNotMeasured: (reason: string) => void;
  /** What the server stores at most; core's `maxImageBytes` if unset. */
  readonly maxBytes?: number;
}

/**
 * The pixels in a point. Null when the screenshot shows more than the app's window, as for an iPhone
 * app on an iPad, or when the story does not reach the window's edges: where it would be on the
 * screen once it is moved is then not known.
 */
function pixelRatioOf({ width, height }: PngSize, { window, container }: Surface): number | null {
  const ratio = width / window.width;
  const isSame = (a: number, b: number): boolean => Math.abs(a - b) <= 1;
  const fills =
    isSame(height / ratio, window.height) &&
    isSame(container.width, window.width) &&
    isSame(container.y + container.height, window.height);
  return fills ? ratio : null;
}

/** The highest Storybook's container may be, in whole points. */
function limitOf({ width }: PngSize, { window, container }: Surface, ratio: number): number {
  const pixels = Math.min(maxHeightPixels, Math.floor(maxPixels / width));
  return Math.floor(pixels / ratio - window.height + container.height);
}

/** A story laid out at a height that shows more of it. */
interface Grown {
  readonly height: number;
  readonly surface: Surface;
  /** False when images that came in since made the story need more than this height. */
  readonly fits: boolean;
  readonly plan: TilePlan;
  readonly screen: PngSize;
  readonly pixelRatio: number;
  /** What not even that height shows. */
  readonly clipped: Clipped | null;
}

/**
 * After so many attempts in which no tile fitted the next, it is the story and not chance: it draws
 * itself differently wherever it is moved to.
 */
const maxUneven = 2;
const unevenReason =
  'the story looks different at another place on the screen, so its parts do not fit together';

const clippedOrNull = (reason: Clipped['reason'], hidden: number): Clipped | null =>
  hidden < leastHidden ? null : clippedBy(reason, hidden);

/** Photographs one story whole, also when it is taller than the screen (ADR 0071). */
export class FullHeight {
  /** How much of the story the screen hides. */
  private hidden = 0;
  /** Set once the story is only photographed as the screen shows it. */
  private givenUp: PictureFacts | null = null;
  private isChanged = false;
  private unevenAttempts = 0;

  constructor(
    private readonly deps: FullHeightDeps,
    private readonly storyId: string,
  ) {}

  /** What to photograph in one attempt: the screen, or the story on a surface that fits it. */
  async prepare(): Promise<Picture> {
    try {
      if (this.unevenAttempts === maxUneven) throw new SurfaceError(unevenReason, 'story');
      return this.givenUp === null ? await this.measured() : await this.onlyScreen(this.givenUp);
    } catch (error) {
      return this.onlyScreen(this.factsOf(error));
    }
  }

  /** Put the story back as it was, if the app still can: Storybook has one container for all. */
  async restore(): Promise<void> {
    // An app that has gone or hangs is for the next selection to find out about.
    await this.putBack().catch(() => undefined);
  }

  /**
   * As `restore`, for a picture that is to show the first screen of the story. An app that does not
   * answer this either may still have the story moved up, and is started again.
   */
  private async putBack(): Promise<void> {
    if (!this.isChanged) return;
    this.isChanged = false;
    await this.show(null, 0).catch((error: unknown) => {
      if (!(error instanceof SurfaceError)) throw error;
      if (error.trouble === 'silence') throw new AppHungError(this.storyId);
    });
  }

  private async measured(): Promise<Picture> {
    const first = await this.show(null, 0);
    const { story, modal } = hiddenOn(first);
    this.hidden = story;
    // A Modal lies over the story and would be in every tile, since it does not move with it.
    if (first.modal !== null) {
      return this.screen({ clipped: clippedOrNull('modal', Math.max(story, modal)) }, first);
    }
    if (story < leastHidden) return this.screen({ clipped: null }, first);
    const grown = await this.grow(first);
    if (grown !== null) return this.tall(grown);
    await this.putBack();
    return this.screen({ clipped: clippedOrNull('inner', story) }, first);
  }

  /** Find the height that shows all that can be shown; null when that is the story's own. */
  private async grow(first: Surface): Promise<Grown | null> {
    const screen = readPngSize(await this.deps.driver.screenshot());
    const pixelRatio = pixelRatioOf(screen, first);
    if (pixelRatio === null) throw new SurfaceError('the app does not fill the screen');
    const limit = limitOf(screen, first, pixelRatio);
    const tolerance = 1 / pixelRatio + summingError;
    const measure = (height: number): Promise<Surface> => this.layOut(height);
    const fitted = await fitHeight({ first, limit, tolerance, measure });
    const { height, atLimit } = fitted;
    if (height === null) return null;
    // The rows of a list that only now are in the story have images of their own.
    await this.show(height, 0, { awaitImages: true });
    // The way to a height counts too: a SafeAreaView keeps the padding it had a point higher.
    const surface = await this.layOut(height);
    const fits =
      looksTheSame(surface, fitted.surface) ||
      hiddenOn(surface).story <= hiddenOn(fitted.surface).story + tolerance;
    const plan = planTall(first, height, screen.height, pixelRatio);
    const clipped = clippedOrNull(atLimit ? 'limit' : 'inner', hiddenOn(surface).story);
    return { height, surface, fits, plan, screen, pixelRatio, clipped };
  }

  private tall({ height, surface, fits, plan, screen, pixelRatio, clipped }: Grown): Picture {
    const camera = {
      show: (offset: number) => this.show(height, offset / pixelRatio),
      shoot: () => this.deps.driver.screenshot(),
    };
    const seams: boolean[] = [];
    const shoot = async (): Promise<Uint8Array> => {
      if (this.givenUp !== null) return camera.shoot();
      const { png, seamsAgree } = await shootTall(plan, camera);
      seams.push(seamsAgree);
      if (png.length <= (this.deps.maxBytes ?? maxImageBytes)) return png;
      this.givenUp = { clipped: clippedOrNull('limit', this.hidden) };
      await this.putBack();
      return camera.shoot();
    };
    const tall = { points: Math.round(plan.height / pixelRatio), shots: plan.tiles.length };
    return {
      passes: 2,
      screen,
      screenshot: () =>
        shoot().catch(async (error: unknown) => {
          this.factsOf(error);
          await this.putBack();
          return camera.shoot();
        }),
      isSound: async () => {
        if (this.givenUp !== null) return true;
        if (!seams.includes(true)) this.unevenAttempts += 1;
        // Rows that came in late would have given it another height.
        return fits && !seams.includes(false) && this.stillLooks(surface, height);
      },
      seen: () => this.givenUp ?? { clipped, tall },
    };
  }

  /** The screen, `measured` as it was before it is photographed. */
  private screen(facts: PictureFacts, measured?: Surface): Picture {
    return {
      passes: 3,
      screenshot: () => this.deps.driver.screenshot(),
      // What comes in late below the fold is not in the picture, and nothing in it says so.
      ...(measured === undefined ? {} : { isSound: () => this.stillLooks(measured, null) }),
      seen: () => facts,
    };
  }

  private async onlyScreen(facts: PictureFacts): Promise<Picture> {
    await this.putBack();
    return this.screen(facts);
  }

  private async stillLooks(before: Surface, height: number | null): Promise<boolean> {
    const now = await this.show(height, 0).catch(() => null);
    return now !== null && looksTheSame(now, before);
  }

  /** Keep to the screen for this story, and say why. Anything but a `SurfaceError` is thrown. */
  private factsOf(error: unknown): PictureFacts {
    if (!(error instanceof SurfaceError)) throw error;
    const isOfApp = error.trouble === 'app';
    if (isOfApp) this.deps.onNotMeasured(error.message);
    this.givenUp = {
      clipped: clippedOrNull('screen', this.hidden),
      ...(isOfApp ? {} : { notMeasured: error.message }),
    };
    return this.givenUp;
  }

  private show(
    height: number | null,
    offset: number,
    also: Pick<SurfaceRequest, 'awaitImages'> = {},
  ): Promise<Surface> {
    this.isChanged ||= height !== null;
    return this.deps.surface(this.storyId, { height, offset, ...also });
  }

  /** Lay the story out at a height, and measure it once it has rendered all it will there. */
  private async layOut(height: number): Promise<Surface> {
    let surface = await this.show(height, 0);
    for (let batch = 1; batch < maxBatches; batch += 1) {
      await this.deps.sleep(batchGapMs);
      const next = await this.show(height, 0);
      if (looksTheSame(surface, next)) return next;
      surface = next;
    }
    return surface;
  }
}
