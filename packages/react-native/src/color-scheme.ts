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
      current = scheme ?? unset;
      if (!hasStory) ofApp = current;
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

/** Another story comes, or Storybook starts this one anew: what was set for this one goes with it. */
export function putBackColorScheme(): void {
  setScheme(ofApp);
}

/** The story on screen is mounted anew, and Storybook does not know: only what it has set itself goes. */
export function rewindColorScheme(): void {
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
export function restoreStoryScheme(): void {
  setScheme(held);
}
