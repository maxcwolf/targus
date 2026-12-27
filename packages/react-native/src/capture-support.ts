import { retryFailedStories } from './error-boundary.ts';
import { imagesLoaded } from './images-loaded.ts';
import { isTargus } from './is-targus.ts';
import { watchNativeDialogs } from './native-dialogs.ts';
import { read } from './native-module.ts';
import { mountedTops, viewsBelow } from './story-tree.ts';

/** Says that the decorator is there, and answers the CLI, before it has reported any story. */
export const captureReadyEvent = 'targus/ready';

/** The CLI says that this is a capture, to an app that has not said it is ready (ADR 0072). */
export const captureStartEvent = 'targus/capture';

/** The CLI asks whether the story on screen animates; the app answers with the second (ADR 0062). */
export const animatingQueryEvent = 'targus/isAnimating';
export const animatingEvent = 'targus/animating';

/** The app opened a native dialog, which will lie over every later story. */
export const nativeDialogEvent = 'targus/nativeDialog';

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
/** Storybook's event to render the story on screen from the start. */
const remountEvent = 'forceRemount';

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
    channel.on(animatingQueryEvent, () => {
      channel.emit(animatingEvent, { animating: hasSpinner() });
    });
    channel.on(selectEvent, (payload) => {
      openEarlyDialog(read(payload, 'storyId'));
    });
    channel.on(remountEvent, retryFailedStories);
    channel.emit(captureReadyEvent, {});
  }
  if (watching) return;
  watching = true;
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

/** The wait before a story counts as shown, or `null` when it can be reported at once. */
export function beforeReport(storyId: string): Promise<void> | null {
  return isCapturing() ? imagesLoaded(storyId) : null;
}

/**
 * A key that changes with the globals during a capture, so that a mode mounts the story anew: a
 * component that reads a global once follows, and one that threw in another mode gets its chance.
 */
export function globalsKey(globals: unknown): string | undefined {
  return isCapturing() && globals !== undefined ? JSON.stringify(globals) : undefined;
}
