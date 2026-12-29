import type { Appearance } from '../contracts/build.ts';
import type { ContentSize } from '../contracts/content-size.ts';
import type { Clipped, IgnoredRegion } from '../contracts/snapshot.ts';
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
 * the web, names elements whose area is not compared. `fullHeight: false`, on a device, captures the
 * screen even when the story is taller (ADR 0071). `diffThreshold` and
 * `diffIncludeAntiAliasing` say how the story is diffed (ADR 0055).
 */
export interface StoryCaptureParameters {
  readonly delay: number | null;
  readonly skip: boolean;
  readonly modes?: readonly CaptureMode[];
  readonly appearances?: readonly Appearance[];
  readonly contentSizes?: readonly ContentSize[];
  readonly fullHeight?: boolean;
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

/** How a story is put on screen to photograph a part of it, in points. */
export interface SurfaceRequest {
  /** The least height of Storybook's story container; null for its own, and at its own place. */
  readonly height: number | null;
  /** How far the container is moved up. */
  readonly offset: number;
  /** Answer only once the remote images that are in the story at this height have loaded. */
  readonly awaitImages?: boolean;
}

/** What the app measured of the story on screen, in points (ADR 0071). Nothing here is negative. */
export interface Surface {
  /** The app's window: the topmost native view. */
  readonly window: { readonly width: number; readonly height: number };
  /** Storybook's story container, where it is when it is not moved. */
  readonly container: { readonly y: number; readonly width: number; readonly height: number };
  /** The parts that scroll up and down, in the order of React's tree. */
  readonly lists: readonly {
    /** How tall its content is, as far as it has rendered: a virtual list goes on with that. */
    readonly content: number;
    /** How tall the part is that shows it. */
    readonly shown: number;
    /** It is in a native Modal. */
    readonly modal: boolean;
  }[];
  /** How far content that does not scroll goes past the container's lower and upper edge. */
  readonly below: number;
  readonly above: number;
  /** How far it goes past the edge of a native Modal; null when none is open. */
  readonly modal: number | null;
}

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
 * What came of a change of the device's settings (ADR 0065): the story is drawn in them, the app was
 * still drawing when the time ran out, or it keeps the appearance it had though it follows others.
 */
export type FollowOutcome = 'drawn' | 'late' | 'kept';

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
   * Give `storyId`, on screen, the height and the place `request` asks for, wait until the app has
   * drawn it, and answer what is still hidden (ADR 0071). Rejects with the reason, for people to
   * read, when the app cannot. A channel without it has the whole story in a screenshot, or cannot
   * tell.
   */
  surface?(storyId: string, request: SurfaceRequest): Promise<Surface>;
  /**
   * What the last screenshot could not show of the story, for a channel without `surface` that can
   * tell. Asked for with `ignoredRegions`.
   */
  clipped?(): Promise<Clipped | null>;
  /**
   * How many remote images of `storyId`, on screen, the app did not wait for any longer, or could not
   * load. Asked for after its screenshots. A channel without it cannot tell.
   */
  missingImages?(storyId: string): number;
  /**
   * The appearance that the story on screen, or a decorator, has set for the app, and keeps whatever
   * the device is set to; null when it follows the device. Asked for after its screenshots. A channel
   * without it cannot tell.
   */
  ownAppearance?(): string | null;
  /**
   * What Storybook said of `storyId`, the story selected last, or null when it said nothing. Asked
   * for once the story is captured. A channel without it knows of no story more than the index has.
   */
  describeStory?(storyId: string): Promise<ReportedStory | null>;
  /**
   * Run `change`, which sets the device, and wait until the app has drawn the story on screen in
   * what the device is set to then: its JavaScript may take seconds, and the screen shows the
   * settings before meanwhile (ADR 0065). Another text size has the story mounted anew, and its play
   * function run again (ADR 0042). An app that never follows a setting is reported once, and not
   * waited for again: that counts as `drawn`.
   */
  followSettings?(
    change: () => Promise<void>,
    wanted: FollowedSettings,
    timeoutMs: number,
  ): Promise<FollowOutcome>;
  /**
   * Take the story on screen down, once it is captured in other settings than the usual ones: what is
   * not there is not mounted anew when the device is put back. The next selection shows a story again,
   * the same one too.
   */
  takeDownStory?(): void;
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
