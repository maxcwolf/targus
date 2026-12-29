import { watchMethod } from './native-dialogs.ts';
import { nativeModule } from './native-module.ts';

// `Appearance.setColorScheme` changes the whole app, and for good. In a capture that would make every
// later story dark, so what a story sets lasts as long as the story (ADR 0065).

/** What follows the device again. */
const unset = 'unspecified';

/** What the app itself had set before its first story, and what is set now. */
let ofApp: unknown = unset;
let current: unknown = unset;
/** What was set when the story on screen was mounted, as by a `beforeEach`. */
let beforeMount: unknown = unset;
/** What the story that is being mounted has set so far. */
let held: unknown = unset;
/** What is there without the story: what a decorator outside `withTargus` has set for it, or `ofApp`. */
let base: unknown = unset;
/**
 * Whose effects React runs now: those of the story, with the decorators inside `withTargus`; those of
 * the decorators outside; or, of either, those of a story that has ended.
 */
let turn: 'story' | 'outside' | 'ended' = 'story';
/** The story before, while Storybook goes on to the next, and what was set. React may not be done with it. */
let ended: { readonly storyId: string; readonly scheme: unknown; readonly base: unknown } | null =
  null;
/** The next story is to be rendered, but a decorator outside `withTargus` may still be loading. */
let isAwaited = false;
let isWatched = false;
let hasStory = false;
/** Calls the method of the native module itself. */
let put: ((scheme: unknown) => void) | null = null;
/** Told whether the story has set another one than the app. */
let tell: (isOwn: boolean) => void = () => undefined;

/** Follow what the app and its stories set; from the module's first use on, to see the app's own. */
export function watchColorScheme(): void {
  if (isWatched) return;
  isWatched = true;
  try {
    put = watchMethod(nativeModule('Appearance'), 'setColorScheme', (open, [scheme]) => {
      if (turn === 'ended') return undefined;
      current = scheme ?? unset;
      if (!hasStory) ofApp = current;
      if (!hasStory || isAwaited || turn === 'outside') base = beforeMount = held = current;
      tell(current !== ofApp);
      return open();
    });
  } catch {
    // As for a native dialog: a module that refuses to be changed goes unnoticed.
  }
}

/** From now on it is a story that sets it. `onOwn` hears whether the one on screen has. */
export function followStoryScheme(onOwn: (isOwn: boolean) => void): void {
  watchColorScheme();
  hasStory = true;
  tell = onOwn;
}

function setScheme(scheme: unknown): void {
  if (current === scheme) return;
  current = scheme;
  put?.(scheme);
  tell(scheme !== ofApp);
}

/** Another story comes: all that was set for this one goes with it, and it can set nothing any more. */
export function endColorScheme(storyId: string): void {
  // Storybook may go on once more before React has rendered anything: this story is gone already then.
  if (ended?.storyId !== storyId) ended = { storyId, scheme: current, base };
  isAwaited = false;
  base = ofApp;
  setScheme(ofApp);
}

/**
 * Storybook comes back to the story, as when the next one was never rendered. It can set one again, and
 * gets back what was set: React may have kept it mounted, and then does not run its effects again.
 */
export function resumeColorScheme(storyId: string): void {
  if (ended?.storyId !== storyId) return;
  const { scheme } = ended;
  base = ended.base;
  ended = null;
  setScheme(scheme);
}

/** Its `beforeEach` is done. Until it is mounted, only decorators outside `withTargus` set anything. */
export function awaitStoryScheme(): void {
  isAwaited = true;
}

/** The story and the decorators inside `withTargus` are being rendered. */
export function arriveStoryScheme(storyId: string): void {
  if (storyId !== ended?.storyId) isAwaited = false;
}

/** The capture is done with the story on screen, but the decorators around it stay. */
export function leaveColorScheme(): void {
  setScheme(ofApp);
}

/** Storybook starts the story on screen anew, and calls its `beforeEach` again. */
export function putBackColorScheme(): void {
  setScheme(base);
  // Again, also when nothing has changed: the CLI takes what was set for this story to be gone.
  if (base !== ofApp) tell(true);
}

/**
 * The story on screen is mounted anew, and Storybook does not know: only what it has set itself goes.
 * One that has ended may still be mounted, but what was set before it is not for the next story.
 */
export function rewindColorScheme(storyId: string): void {
  if (storyId === ended?.storyId) return;
  setScheme(beforeMount);
}

/** The new story has been rendered, but the one before it may not have been taken down yet. */
export function beginStoryScheme(): void {
  beforeMount = current;
  held = current;
}

/** What is set by now is of the new story. */
export function holdStoryScheme(): void {
  held = current;
}

/** What was set since then is of the story before, which cleaned up after itself. */
export function restoreStoryScheme(storyId: string): void {
  if (storyId !== ended?.storyId) setScheme(held);
  enterStoryScheme(storyId);
  // Once React has run the effects of the whole app, and before anything that those of the story await.
  void Promise.resolve().then(leaveStoryScheme);
}

/** What is set from now on is of the story, or of a decorator inside `withTargus`. */
export function enterStoryScheme(storyId: string): void {
  turn = storyId === ended?.storyId ? 'ended' : 'story';
}

/** The story has had its turn: what is set from now on is of the decorators outside `withTargus`. */
export function exitStoryScheme(storyId: string): void {
  turn = storyId === ended?.storyId ? 'ended' : 'outside';
}

/** React is done with the effects of the story, or with taking it down. */
export function leaveStoryScheme(): void {
  turn = 'story';
}
