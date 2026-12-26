import type { ContentSize } from '../contracts/content-size.ts';
import type { IgnoredRegion } from '../contracts/snapshot.ts';

/** One entry of the story index the app reports over `RN_GET_INDEX`. */
export interface StoryIndexEntry {
  readonly id: string;
  readonly title: string;
  readonly name: string;
}

/** A viewport size in CSS pixels; a `null` side keeps the run's. */
export interface ModeViewport {
  readonly width: number | null;
  readonly height: number | null;
}

/** The value of a Storybook global, as a mode sets it: any JSON value. */
export type GlobalValue =
  | string
  | number
  | boolean
  | null
  | readonly GlobalValue[]
  | { readonly [key: string]: GlobalValue };

/**
 * A named set of Storybook globals, and optionally a viewport, that a story is captured in
 * (web-plan.md step W5). Each mode is its own snapshot variant, named after the mode.
 */
export interface CaptureMode {
  readonly name: string;
  readonly globals: Readonly<Record<string, GlobalValue>>;
  readonly viewport: ModeViewport | null;
}

/**
 * A story's validated `parameters.targus`, as the app reported it after the story committed
 * (ADR 0022). `delay` is `null` when the story set none, so the capture uses `--settle`.
 * `modes`, when set, replaces the single default capture with one capture per mode; an empty
 * list (every mode disabled) captures nothing. `contentSizes`, on a device, adds one capture per
 * size to the default one (ADR 0042); the default size is never in the list. `ignoreSelectors`, on
 * the web, names elements whose area is not compared. `diffThreshold` and
 * `diffIncludeAntiAliasing` say how the story is diffed (ADR 0055).
 */
export interface StoryCaptureParameters {
  readonly delay: number | null;
  readonly skip: boolean;
  readonly modes?: readonly CaptureMode[];
  readonly contentSizes?: readonly ContentSize[];
  readonly diffThreshold?: number;
  readonly diffIncludeAntiAliasing?: boolean;
  readonly ignoreSelectors?: readonly string[];
}

/**
 * What happened after the CLI asked the app to show a story. A `rendered` selection carries
 * `parameters` when the app's `withTargus` decorator reported them; without the decorator it has
 * none, and the capture applies the defaults.
 */
export type StorySelection =
  | { readonly kind: 'rendered'; readonly parameters?: StoryCaptureParameters }
  | { readonly kind: 'error'; readonly message: string };

/**
 * The Storybook channel between the CLI and the app (ADR 0008). The adapter,
 * `WsStorybookChannel` in `packages/cli`, hosts the websocket server the app connects to.
 */
export interface StorybookChannel {
  /** Wait for the app to connect, then return the index it actually loaded. */
  getIndex(): Promise<readonly StoryIndexEntry[]>;
  /**
   * Emit `setCurrentStory` and resolve on `storyRendered`/`storyUnchanged` (`rendered`) or on
   * `targus/storyError` (`error`). When the app runs the `withTargus` decorator, `rendered` waits
   * for its `targus/storyParameters` report and carries the story's parameters; an invalid
   * `parameters.targus` is an `error`. Rejects after `timeoutMs`. `rendered` means React
   * committed, not that the frame was painted, so callers still apply the settle delay.
   */
  selectStory(storyId: string, timeoutMs: number, mode?: CaptureMode): Promise<StorySelection>;
  /**
   * Whether `selectStory` can apply a `CaptureMode`. A channel without it captures each story
   * once, in its default globals, whatever modes the story sets.
   */
  readonly supportsModes?: boolean;
  /**
   * The rectangles of the story on screen that its author marked to be ignored, in whole pixels of
   * the screenshot from its top left corner (ADR 0055). Asked for right after the screenshots of
   * each attempt. A channel without it ignores nothing.
   */
  ignoredRegions?(): Promise<readonly IgnoredRegion[]>;
  /**
   * Resolve when the app, having connected, drops its last connection (ADR 0021). Never resolves
   * if the app never connects or when the CLI itself calls `close`.
   */
  whenDisconnected(): Promise<void>;
  /** Close the server and every client connection. */
  close(): Promise<void>;
}
