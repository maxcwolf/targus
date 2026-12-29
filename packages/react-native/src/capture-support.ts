import {
  awaitStoryScheme,
  endColorScheme,
  followStoryScheme,
  leaveColorScheme,
  putBackColorScheme,
  resumeColorScheme,
  rewindColorScheme,
} from './color-scheme.ts';
import { setOwnAppearance, takeDownStory } from './drawn-settings.ts';
import { imagesLoaded } from './images-loaded.ts';
import { whenInFront } from './in-front.ts';
import { isTargus } from './is-targus.ts';
import { watchNativeDialogs } from './native-dialogs.ts';
import { read } from './native-module.ts';
import { forgetStory, mountedTops, viewsBelow } from './story-tree.ts';

/** Says that the decorator is there, and answers the CLI, before it has reported any story. */
export const captureReadyEvent = 'targus/ready';

/** The app is in front of everything else. With `tellsFront`, `targus/ready` says that this will come. */
export const inFrontEvent = 'targus/inFront';

/** The CLI says that this is a capture, to an app that has not said it is ready (ADR 0072). */
export const captureStartEvent = 'targus/capture';

/** The CLI asks whether the story on screen animates; the app answers with the second (ADR 0062). */
export const animatingQueryEvent = 'targus/isAnimating';
export const animatingEvent = 'targus/animating';

/** The app opened a native dialog, which will lie over every later story. */
export const nativeDialogEvent = 'targus/nativeDialog';

/** The story on screen is about to be mounted anew, and will report again (ADR 0065). */
export const remountingEvent = 'targus/remounting';
/** The CLI is done with the story on screen, and is about to put the device back. */
export const takeDownEvent = 'targus/takeDown';

/** The part of Storybook's channel this needs. */
export interface CaptureChannel {
  emit(event: string, ...args: unknown[]): void;
  on?(event: string, listener: (payload?: unknown) => void): void;
}

/**
 * Whether a native view never holds still: the spinner of `ActivityIndicator`, or of a
 * `RefreshControl` that is refreshing. iOS turns them outside JavaScript, reduced motion or not.
 */
function isSpinner(name: string, props: object): boolean {
  if (name.endsWith('ActivityIndicatorView')) return Reflect.get(props, 'animating') !== false;
  return (
    /PullToRefreshView$|RefreshControl$/.test(name) && Reflect.get(props, 'refreshing') === true
  );
}

function hasSpinner(): boolean {
  return mountedTops().some((top) => viewsBelow(top, isSpinner).length > 0);
}

/** Storybook's event for a story chosen from outside: during a capture, by the CLI. */
const selectEvent = 'setCurrentStory';
/** Storybook's event for each step it takes to render a story. */
const phaseEvent = 'storyRenderPhaseChanged';
/** Storybook's event to render the story on screen from the start. */
const remountEvent = 'forceRemount';
/** Storybook's event to change its globals, and render the story on screen in them. */
const globalsEvent = 'updateGlobals';

/** The channels on which the CLI can say that this is a capture. */
const listening = new WeakSet<CaptureChannel>();
const answering = new WeakSet<CaptureChannel>();
/** Whether the CLI has said so. */
let isTold = false;
let watching = false;
/** The story rendered last. */
let current = '';
/** Whether the CLI, which can be heard, has yet to select its first story. */
let isUnselected = false;
/** Storybook will hand the story its context again, to be mounted anew with. */
let isRemountDue = false;
let remounts = 0;
/** The dialog that a story opened before that. */
let early: { readonly storyId: string; readonly open: () => unknown } | null = null;

/**
 * The app opens a story by itself when it starts, the first one or the last one shown. Its dialog
 * would lie over whatever the CLI selects then, again after each launch, so it waits until the CLI
 * selects that very story.
 */
function openEarlyDialog(storyId: unknown): void {
  const dialog = early;
  isUnselected = false;
  early = null;
  if (dialog?.storyId === storyId) dialog?.open();
}

/**
 * Whether the app's stories are being captured. iOS says so at launch; on Android the CLI has to, once
 * the first story is there, so it can become true while the app runs.
 */
export const isCapturing = (): boolean => isTold || isTargus();

/** The story is mounted anew: until it is, there is no story. */
function announceRemount(
  storyId: string,
  resolve: () => Pick<CaptureChannel, 'emit'> | undefined,
): void {
  forgetStory(storyId);
  resolve()?.emit(remountingEvent, { storyId });
}

/** The story is mounted anew for another text size, which Storybook knows nothing of. */
export function resizeStory(
  storyId: string,
  resolve: () => Pick<CaptureChannel, 'emit'> | undefined,
): void {
  rewindColorScheme(storyId);
  announceRemount(storyId, resolve);
}

/**
 * Storybook is done with the story before, and calls the loaders and the `beforeEach` of the next
 * one now. It does nothing for a story that is on screen already, which keeps what it has set.
 */
function onPhase(payload: unknown): void {
  const phase = read(payload, 'newPhase');
  if (read(payload, 'storyId') === current) {
    if (phase === 'loading') resumeColorScheme(current);
    return;
  }
  if (phase === 'loading') endColorScheme(current);
  if (phase === 'rendering') awaitStoryScheme();
}

function answer(channel: CaptureChannel, resolve: () => CaptureChannel | undefined): void {
  channel.on?.(animatingQueryEvent, () => {
    channel.emit(animatingEvent, { animating: hasSpinner() });
  });
  channel.on?.(phaseEvent, onPhase);
  channel.on?.(selectEvent, (payload) => {
    openEarlyDialog(read(payload, 'storyId'));
  });
  channel.on?.(globalsEvent, putBackColorScheme);
  channel.on?.(takeDownEvent, () => {
    leaveColorScheme();
    takeDownStory();
  });
  channel.on?.(remountEvent, (payload) => {
    // Only for its play function: a Modal that is mounted twice in a row is not shown at all.
    if (read(payload, 'keepsMount') === true) return;
    isRemountDue = true;
    putBackColorScheme();
    announceRemount(current, resolve);
  });
  const tellsFront = whenInFront(() => {
    channel.emit(inFrontEvent, {});
  });
  channel.emit(captureReadyEvent, tellsFront ? { tellsFront } : {});
}

/**
 * Tell the CLI, over `resolve`'s channel, what it cannot see from outside. Called for every story,
 * since the channel may be replaced; does its work once. Without a capture it only listens for one.
 */
export function supportCapture(storyId: string, resolve: () => CaptureChannel | undefined): void {
  current = storyId;
  const channel = resolve();
  if (!isCapturing()) {
    if (channel?.on === undefined || listening.has(channel)) return;
    listening.add(channel);
    channel.on(captureStartEvent, () => {
      isTold = true;
      supportCapture(current, resolve);
    });
    return;
  }
  if (channel?.on !== undefined && !answering.has(channel)) {
    answering.add(channel);
    isUnselected = !watching;
    answer(channel, resolve);
  }
  if (watching) return;
  watching = true;
  followStoryScheme(setOwnAppearance);
  watchNativeDialogs((open) => {
    const openAndTell = (): unknown => {
      resolve()?.emit(nativeDialogEvent, {});
      return open();
    };
    if (!isUnselected) return openAndTell();
    early = { storyId: current, open: openAndTell };
    return undefined;
  });
}

/**
 * The wait before a story counts as shown, which answers how many of its images are missing then;
 * `null` when it can be reported at once.
 */
export function beforeReport(storyId: string): Promise<number> | null {
  return isCapturing() ? imagesLoaded(storyId) : null;
}

/**
 * During a capture, a key that changes when the story is to be mounted anew. With the globals, so
 * that a component that reads a global once follows a mode; and when Storybook remounts the story,
 * which would else keep what React has mounted, and with it the error of one that has thrown.
 */
export function mountKey(globals: unknown): string | undefined {
  if (!isCapturing()) return undefined;
  if (isRemountDue) remounts += 1;
  isRemountDue = false;
  return JSON.stringify([remounts, globals]);
}
