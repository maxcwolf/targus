import { ask, deviceEvents, nativeModule, read } from './native-module.ts';

/** The event behind React Native's `AppState`. */
const stateChanged = 'appStateDidChange';

/**
 * Call `onFront` once, as soon as the app is in front of everything else: it can draw a story while
 * iOS, on a busy machine, still shows the home screen (ADR 0065). Answers false, and never calls it,
 * in an app that cannot tell.
 */
export function whenInFront(onFront: () => void): boolean {
  const appState = nativeModule('AppState');
  const emitter = deviceEvents();
  const canTell = [read(appState, 'getCurrentAppState'), read(emitter, 'addListener')];
  if (!canTell.every((method) => typeof method === 'function')) return false;
  let isTold = false;
  const hear = (event: unknown): void => {
    if (isTold || read(event, 'app_state') !== 'active') return;
    isTold = true;
    onFront();
  };
  ask(emitter, 'addListener', stateChanged, hear);
  // The native module keeps a change to itself until somebody has said that they listen.
  ask(appState, 'addListener', stateChanged);
  // Asked last, so that no change is missed in between.
  ask(appState, 'getCurrentAppState', hear, () => undefined);
  return true;
}
