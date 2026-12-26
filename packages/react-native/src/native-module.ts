/** `value[key]`, when `value` is an object or a function that has it. */
export function read(value: unknown, key: string): unknown {
  const isObject = (typeof value === 'object' && value !== null) || typeof value === 'function';
  return isObject ? (Reflect.get(value, key) as unknown) : undefined;
}

function call(target: unknown, ...args: unknown[]): unknown {
  return typeof target === 'function' ? (target as (...args: unknown[]) => unknown)(...args) : null;
}

/**
 * One of React Native's native modules, from the globals its own module registry reads: the first
 * in an app on the new architecture, the second in one on the old. This package does not import
 * `react-native`, so it also loads in a web Storybook, where neither exists.
 */
export function nativeModule(name: string): unknown {
  return (
    read(read(globalThis, 'nativeModuleProxy'), name) ??
    call(read(globalThis, '__turboModuleProxy'), name)
  );
}
