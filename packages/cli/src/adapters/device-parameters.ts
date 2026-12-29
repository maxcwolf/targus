type Entries = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Entries =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The keys of `parameters.chromatic` that a story sets for its web captures. */
const webKeys = new Set(['modes', 'viewports', 'ignoreSelectors']);

/**
 * `parameters.chromatic` as a device reads it. Its modes name the globals and viewports of the web
 * Storybook, which the one in the app need not have.
 */
export function withoutWebKeys(chromatic: unknown): unknown {
  if (!isObject(chromatic)) return chromatic;
  return Object.fromEntries(Object.entries(chromatic).filter(([key]) => !webKeys.has(key)));
}

function withoutViewport(mode: unknown): unknown {
  if (!isObject(mode)) return mode;
  return Object.fromEntries(Object.entries(mode).filter(([key]) => key !== 'viewport'));
}

/**
 * `parameters.targus` with its modes as a device can apply them. It has one viewport, so modes that
 * differ in nothing else are one capture, under the first name; and when that is all there is, the
 * story has no modes.
 */
export function withDeviceModes(targus: unknown): unknown {
  if (!isObject(targus) || !isObject(targus.modes)) return targus;
  const all = Object.entries(targus.modes);
  const enabled = all.filter(([, mode]) => !isObject(mode) || mode.disable !== true);
  // A story that disables every mode it has is captured in none.
  if (enabled.length === 0) return targus;
  const modes = new Map<string, [string, unknown]>();
  for (const [name, mode] of enabled) {
    const rest = withoutViewport(mode);
    const key = JSON.stringify(rest);
    if (!modes.has(key)) modes.set(key, [name, rest]);
  }
  const [first, ...others] = [...modes.keys()];
  const isDefault = first === '{}' && others.length === 0;
  return { ...targus, modes: isDefault ? {} : Object.fromEntries(modes.values()) };
}
