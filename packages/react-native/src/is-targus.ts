import { nativeModule, read } from './native-module.ts';

/**
 * The launch argument `targus capture` starts the app with (`-targus 1`). iOS turns such a pair
 * into a setting that lasts as long as the process, which React Native's `SettingsManager` module
 * hands to JavaScript.
 */
const launchArgument = 'targus';

function launchedByTargus(): boolean {
  const manager = nativeModule('SettingsManager');
  const getConstants = read(manager, 'getConstants');
  if (typeof getConstants !== 'function') return false;
  const constants: unknown = Reflect.apply(getConstants, manager, []);
  return String(read(read(constants, 'settings'), launchArgument)) === '1';
}

let answer: boolean | undefined;

/**
 * Whether `targus` launched this app to capture its stories. It answers at once and never changes
 * while the app runs, so it can be read anywhere: at the top of `preview.tsx` to freeze the
 * clock, or in a component to draw a still frame of an animation. False in every other run of
 * the app and on the web.
 *
 * Always false on Android, also during a capture, of which `withTargus` learns only later. An app that is captured there tests a variable of
 * its build beside this: `isTargus() || process.env.EXPO_PUBLIC_TARGUS === 'true'`.
 */
export function isTargus(): boolean {
  answer ??= launchedByTargus();
  return answer;
}
