import { nativeModule, read } from './native-module.ts';

/**
 * What opens a dialog that the system, not React, puts on screen: `Alert`, `ActionSheetIOS` and
 * `Share` on iOS, then `Alert` and `Share` on Android.
 */
const openers = [
  ['AlertManager', 'alertWithArgs'],
  ['ActionSheetManager', 'showActionSheetWithOptions'],
  ['ActionSheetManager', 'showShareActionSheetWithOptions'],
  ['DialogManagerAndroid', 'showAlert'],
  ['ShareModule', 'share'],
] as const;

/**
 * React Native keeps only a weak reference to the object that stands for a native module, so it is
 * kept here: a new one would not have the methods replaced below.
 */
const watched: unknown[] = [];

/** Replace `module[method]` with what `onCall` makes of a call. */
function watch(module: unknown, method: string, onCall: (open: () => unknown) => unknown): void {
  const original = read(module, method);
  if (typeof module !== 'object' || module === null || typeof original !== 'function') return;
  Reflect.set(module, method, (...args: unknown[]): unknown =>
    onCall(() => Reflect.apply(original, module, args) as unknown),
  );
  watched.push(module);
}

/**
 * Call `onCall` each time the app opens a native dialog, with what opens it. Such a dialog stays
 * when Storybook switches story, so the CLI has to know of it (ADR 0062).
 */
export function watchNativeDialogs(onCall: (open: () => unknown) => unknown): void {
  for (const [name, method] of openers) {
    try {
      watch(nativeModule(name), method, onCall);
    } catch {
      // A module that refuses to be read or changed: its dialogs go unnoticed, the story does not.
    }
  }
}
