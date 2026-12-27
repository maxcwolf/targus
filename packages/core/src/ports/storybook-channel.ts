import type { Appearance } from '../contracts/build.ts';
import type { ContentSize } from '../contracts/content-size.ts';
import type { IgnoredRegion } from '../contracts/snapshot.ts';
import type { StoryDescription } from '../stories/describe-story.ts';

/** One entry of the story index the app reports over `RN_GET_INDEX`. */
export interface StoryIndexEntry {
  readonly id: string;
  readonly title: string;
  readonly name: string;
  /** The story file, relative to the folder the bundler ran in. */
  readonly importPath?: string | undefined;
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
 * list (every mode disabled) captures nothing. `appearances` and `contentSizes`, on a device, add
 * captures in light or dark mode and at other text sizes (ADR 0042, ADR 0062); the default size is
 * never in the list, and an empty one turns the project's own off. `ignoreSelectors`, on
 * the web, names elements whose area is not compared. `diffThreshold` and
 * `diffIncludeAntiAliasing` say how the story is diffed (ADR 0055).
 */
export interface StoryCaptureParameters {
  readonly delay: number | null;
  readonly skip: boolean;
  readonly modes?: readonly CaptureMode[];
  readonly appearances?: readonly Appearance[];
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
 * What the app shows after a screenshot of a story was taken: that story, another one that took
 * its place, or nothing, because the story threw after it had rendered (ADR 0057).
 */
export type ShownStory =
  | { readonly kind: 'shown' }
  | { readonly kind: 'replaced'; readonly by: string }
  | { readonly kind: 'error'; readonly message: string };

/** What Storybook said of a story, for the review UI to show beside its captures. */
export interface ReportedStory extends StoryDescription {
  readonly hasPlay: boolean;
}

/** What the device is set to while a story is on screen, for `StorybookChannel.followSettings`. */
export interface FollowedSettings {
  readonly appearance: Appearance;
  /** The text size becomes another one than it is. */
  readonly isOtherSize: boolean;
}

/**
 * The Storybook channel between the CLI and the app (ADR 0008). The adapter,
 * `WsStorybookChannel` in `packages/cli`, hosts the websocket server the app connects to.
 */
export interface StorybookChannel {
  /** Wait for the app to connect, then return the index it actually loaded. */
  getIndex(): Promise<readonly StoryIndexEntry[]>;
  /**
   * Emit `setCurrentStory` and resolve once the story is on screen (`rendered`) or has failed
   * (`error`). When the app runs the `withTargus` decorator, `rendered` waits for its report from
   * inside the story. It carries the story's parameters when the app sent them; invalid ones are
   * an `error`. Rejects after `timeoutMs`. `rendered` means React committed, not that the frame
   * was painted, so callers still apply the settle delay.
   */
  selectStory(storyId: string, timeoutMs: number, mode?: CaptureMode): Promise<StorySelection>;
  /**
   * Whether the app still shows `storyId`, the story selected last. The capture asks after each
   * screenshot, so an image is never saved under another story's name (ADR 0057). A channel that
   * loads a page per story leaves it out.
   */
  shownStory?(storyId: string): ShownStory;
  /**
   * Whether the app has reported a story through the `withTargus` decorator. Left out by a
   * channel that needs no decorator.
   */
  readonly decorated?: boolean;
  /**
   * Whether `selectStory` can apply a `CaptureMode`. A channel without it captures each story
   * once, in its default globals, whatever modes the story sets. A selection without a mode has
   * the project's own globals again.
   */
  readonly supportsModes?: boolean;
  /**
   * The rectangles of the story on screen that its author marked to be ignored, in whole pixels of
   * the screenshot from its top left corner (ADR 0055). Asked for right after the screenshots of
   * each attempt. A channel without it ignores nothing.
   */
  ignoredRegions?(): Promise<readonly IgnoredRegion[]>;
  /**
   * Whether something in the story on screen never holds still, such as a native spinner, so that
   * two equal screenshots of it are chance (ADR 0062). Asked for once they are equal. A channel
   * without it cannot tell.
   */
  isAnimating?(): Promise<boolean>;
  /**
   * What Storybook said of `storyId`, the story selected last, or null when it said nothing. Asked
   * for once the story is captured. A channel without it knows of no story more than the index has.
   */
  describeStory?(storyId: string): Promise<ReportedStory | null>;
  /**
   * Run `change`, which sets the device, and wait until the app has drawn the story on screen in
   * what the device is set to then: its JavaScript may take seconds, and the screen shows the
   * settings before meanwhile (ADR 0065). False when it was still drawing after `timeoutMs`. An app
   * that does not follow a setting is reported once, and not waited for again.
   */
  followSettings?(
    change: () => Promise<void>,
    wanted: FollowedSettings,
    timeoutMs: number,
  ): Promise<boolean>;
  /**
   * Whether the app has opened a native dialog since it was launched: an alert, an action sheet or
   * a share sheet. It lies over every story from then on, and only a relaunch closes it.
   */
  readonly dialogOpened?: boolean;
  /**
   * Run `launch`, which starts the app anew, without taking the lost connection for a crash, or
   * after one. Resolves once the app has connected again and opened its first story, as for
   * `getIndex`.
   */
  relaunch?(launch: () => Promise<void>): Promise<void>;
  /**
   * Resolve when the app, having connected, drops its last connection (ADR 0021), after which
   * everything else rejects until `relaunch`. Never resolves if the app never connects or when the
   * CLI itself calls `close`. After a `relaunch` it is about the app started then.
   */
  whenDisconnected(): Promise<void>;
  /** Close the server and every client connection. */
  close(): Promise<void>;
}
