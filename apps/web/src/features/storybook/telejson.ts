// Storybook's channel speaks telejson: JSON in which what JSON lacks is written as a marked string.
// Only the marks that can stand for a value of a control are read here. Nothing is ever evaluated.

const duplicate = '_duplicate_';
const undefinedMark = '_undefined_';

/** A value that is no text, though JSON writes it as one: a date, a function. It has only words. */
export class Mark {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

/** The marks of such values, and the words for each. */
const marks: readonly (readonly [RegExp, (...parts: string[]) => string])[] = [
  [/^_date_(.*)$/s, (date) => date],
  [/^_regexp_([^|]*)\|(.*)$/s, (flags, source) => `/${source}/${flags}`],
  [/^_function_([^|]*)\|/, (name) => `function ${name}`.trim()],
  [/^_g?symbol_(.*)$/s, (name) => `Symbol(${name})`],
  [/^_bigint_(-?\d+)$/, (digits) => digits],
  [/^_(-?Infinity|NaN)_$/, (number) => number],
];

/** What `text` stands for, or `text` itself when it is no mark. */
function unmark(text: string): Mark | string {
  for (const [mark, words] of marks) {
    const found = mark.exec(text);
    if (found) return new Mark(words(...found.slice(1)));
  }
  return text;
}

/** What is at `path` in `root`, through own properties only. */
function valueAt(root: unknown, path: readonly unknown[]): unknown {
  let value = root;
  for (const key of path) {
    if (typeof value !== 'object' || value === null || typeof key !== 'string') return undefined;
    if (!Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/** The path in a `_duplicate_["event","args","0"]`: where the same object was written before. */
function duplicatePath(mark: string): readonly unknown[] {
  try {
    const path: unknown = JSON.parse(mark.slice(duplicate.length));
    return Array.isArray(path) ? path : ['not a path'];
  } catch {
    return ['not a path'];
  }
}

/** Reads the marked strings of one parsed message, a value at a time. */
export type ReadValue = (value: unknown) => unknown;

/** A reader of the values of `message`, which the marks for a repeated object point into. */
export function telejsonReader(message: unknown): ReadValue {
  return (value) => {
    if (typeof value !== 'string') return value;
    if (value === undefinedMark) return undefined;
    // An object is written in full once, so what the path leads to is no mark itself.
    if (value.startsWith(duplicate)) return valueAt(message, duplicatePath(value));
    return unmark(value);
  };
}

/** `value` as Storybook reads it; `undefined`, which JSON would leave out, unsets an arg. */
export function toTelejson(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) => (item === undefined ? undefinedMark : item));
}
