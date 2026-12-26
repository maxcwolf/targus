/**
 * The launch argument `targus capture` starts the app with (`-targus 1`). iOS turns such a pair
 * into a setting that lasts as long as the process, which React Native's `SettingsManager` module
 * hands to JavaScript.
 */
const launchArgument = 'targus';

/** `value[key]`, when `value` is an object or a function that has it. */
function read(value: unknown, key: string): unknown {
  const isObject = (typeof value === 'object' && value !== null) || typeof value === 'function';
  return isObject ? (Reflect.get(value, key) as unknown) : undefined;
}

function call(target: unknown, ...args: unknown[]): unknown {
  return typeof target === 'function' ? (target as (...args: unknown[]) => unknown)(...args) : null;
}

/**
 * React Native's `SettingsManager`, from the globals its own module registry reads: the first in
 * an app on the new architecture, the second in one on the old. This package does not import
 * `react-native`, so it also loads in a web Storybook, where neither exists.
 */
function settingsManager(): unknown {
  return (
    read(read(globalThis, 'nativeModuleProxy'), 'SettingsManager') ??
    call(read(globalThis, '__turboModuleProxy'), 'SettingsManager')
  );
}

function launchedByTargus(): boolean {
  const manager = settingsManager();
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
 * the app, on every other platform and on the web.
 */
export function isTargus(): boolean {
  answer ??= launchedByTargus();
  return answer;
}
