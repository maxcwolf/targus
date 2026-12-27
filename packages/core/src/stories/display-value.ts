import { maxDisplayValueLength } from '../contracts/story-details.ts';
import { shortened } from '../contracts/text.ts';
import { property, resolveTelejson } from './telejson.ts';

/** The marks telejson writes for what JSON lacks, and how each is shown. */
const marks: readonly (readonly [RegExp, (...parts: string[]) => string])[] = [
  [/^_date_(.*)$/s, (date) => date],
  [/^_regexp_([^|]*)\|(.*)$/s, (flags, source) => `/${source}/${flags}`],
  [/^_function_([^|]*)\|/, (name) => `function ${name}`.trim()],
  [/^_g?symbol_(.*)$/s, (name) => `Symbol(${name})`],
  [/^_bigint_(-?\d+)$/, (digits) => digits],
  [/^_(-?Infinity|NaN)_$/, (number) => number],
  // What lies too deep to be sent.
  [/^\[(?:Object|Array\(\d+\))\]$/, () => '…'],
];

/** Notes telejson adds to an object that is an instance of a class. */
const classNotes = new Set(['__isClassInstance__', '__className__']);

/** What a mark stands for, in words; null for text that is no mark. */
function markText(text: string): string | null {
  for (const [mark, shown] of marks) {
    const found = mark.exec(text);
    if (found) return shown(...found.slice(1));
  }
  return null;
}

/** Whether `value`, though it arrived as text, stands for something else: a date, a function. */
export const isTelejsonMark = (value: unknown): boolean =>
  typeof value === 'string' && markText(value) !== null;

/** `TypeError: no net`. The stack that telejson sends along names files of the machine. */
function errorText(value: object, payload: unknown): string | null {
  if (property(value, '__isConvertedError__') !== true) return null;
  const properties = resolveTelejson(property(value, 'errorProperties'), payload);
  const text = (name: string): string => {
    const part = property(properties, name);
    return typeof part === 'string' ? part : '';
  };
  return [text('name') || 'Error', text('message')].filter((part) => part !== '').join(': ');
}

/** `<Icon />` for a React element, whose props say little in one line; null for anything else. */
function elementText(value: object, payload: unknown): string | null {
  const kind = property(value, '$$typeof');
  if (typeof kind !== 'string' || !/^_g?symbol_react\..*element$/.test(kind)) return null;
  const type = resolveTelejson(property(value, 'type'), payload);
  if (typeof type !== 'string') return '<… />';
  const [, name = type] = /^_function_([^|]*)/.exec(type) ?? [];
  return `<${name === '' || name.startsWith('_') ? '…' : name} />`;
}

/** Each item written with `write`, until `room` is used up. */
function joined<Item>(
  items: readonly Item[],
  room: number,
  write: (item: Item, room: number) => string,
): string {
  let text = '';
  for (const item of items) {
    if (text.length > room) break;
    text += `${text === '' ? '' : ', '}${write(item, room - text.length)}`;
  }
  return text;
}

function objectText(value: object, payload: unknown, room: number): string {
  const className = property(value, '__className__');
  const fields = Object.entries(value).filter(([key]) => !classNotes.has(key));
  const inside = joined(fields, room, ([key, item], left) => {
    const name = /^[\w$]+$/.test(key) ? key : JSON.stringify(key);
    return `${name}: ${write(item, payload, left)}`;
  });
  if (typeof className !== 'string') return inside === '' ? '{}' : `{ ${inside} }`;
  // What a Map holds, or a class keeps private, is not sent, so it is not said to be empty.
  return `${className} { ${inside === '' ? '…' : inside} }`;
}

/**
 * Stops soon after `room` characters, which every level of nesting takes some of: a value can be
 * huge, or contain itself.
 */
function write(value: unknown, payload: unknown, room: number): string {
  if (room <= 0) return '…';
  const found = resolveTelejson(value, payload);
  if (typeof found === 'string') {
    const text = found.slice(0, room + 1);
    return markText(text) ?? JSON.stringify(text);
  }
  if (typeof found !== 'object' || found === null) return String(found);
  if (!Array.isArray(found)) {
    return (
      elementText(found, payload) ??
      errorText(found, payload) ??
      objectText(found, payload, room - 2)
    );
  }
  return `[${joined(found, room - 2, (item, left) => write(item, payload, left))}]`;
}

/**
 * A value of a story as one line of text: `"Save"`, `{ id: 1, tags: ["new"] }`, `<Icon />`. `value`
 * was found in `payload`, the first argument of a message on Storybook's channel, where telejson
 * wrote it.
 */
export function displayValue(value: unknown, payload: unknown = value): string {
  return shortened(write(value, payload, maxDisplayValueLength), maxDisplayValueLength);
}
