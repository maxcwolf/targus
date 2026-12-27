// Storybook's channel speaks telejson: JSON in which what JSON lacks is written as a marked string.

/**
 * What telejson sends for `undefined` (an app on an older decorator sends `targus: undefined` for
 * every story that sets no parameters).
 */
export const telejsonUndefined = '_undefined_';

/**
 * What telejson sends for an object or array it has sent before in the same message, such as a
 * constant that two parameters share: this, then the JSON path of the first one.
 */
const telejsonDuplicate = '_duplicate_';

/** How many references are followed one inside the other; only a circular value has more. */
const maxReferences = 5;

function pathOf(reference: string): readonly unknown[] | null {
  try {
    const path: unknown = JSON.parse(reference.slice(telejsonDuplicate.length));
    return Array.isArray(path) ? path : null;
  } catch {
    return null;
  }
}

/** The value of an own property, or undefined when there is none. */
export function property(value: unknown, key: unknown): unknown {
  if (typeof value !== 'object' || value === null || typeof key !== 'string') return undefined;
  return Object.hasOwn(value, key) ? (Reflect.get(value, key) as unknown) : undefined;
}

const isReference = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(telejsonDuplicate);

/**
 * What `value`, found in `payload`, stands for: the object a reference points to, `undefined` for
 * its mark, else itself. The values inside it are left as they are. `payload` is the first argument
 * of the message, which a reference's path starts above: `args`, then `0`, and in a browser `event`
 * before those.
 */
export function resolveTelejson(value: unknown, payload: unknown): unknown {
  if (value === telejsonUndefined) return undefined;
  if (!isReference(value)) return value;
  const path = pathOf(value) ?? [];
  const start = path.indexOf('args');
  if (start === -1) return undefined;
  const target = path.slice(start + 2).reduce(property, payload);
  // An object is written in full the first time, so a reference never leads to another.
  return isReference(target) ? undefined : target;
}

/** `value`, found in `payload`, as it was before Storybook serialised it, functions apart. */
export function fromTelejson(value: unknown, payload: unknown, references = 0): unknown {
  const isRepeated = isReference(value);
  if (isRepeated && references === maxReferences) return undefined;
  const found = resolveTelejson(value, payload);
  const depth = isRepeated ? references + 1 : references;
  const decode = (item: unknown): unknown => fromTelejson(item, payload, depth);
  if (Array.isArray(found)) return found.map(decode);
  if (typeof found !== 'object' || found === null) return found;
  return Object.fromEntries(Object.entries(found).map(([key, item]) => [key, decode(item)]));
}
