import {
  addImport,
  closingBracket,
  insertAt,
  itemsOf,
  maskCode,
  maskComments,
  type Span,
} from './source-text.ts';

/**
 * What Storybook has to do during a capture, and only then: show the story alone, let the CLI
 * choose it, and not open the story of last time.
 */
const options = [
  { name: 'onDeviceUI', on: false },
  { name: 'enableWebsockets', on: true },
  { name: 'shouldPersistSelection', on: false },
] as const;

/** The value of `name` in the object literal at `object`, or null. */
function valueOf(text: string, object: Span, name: string): Span | null {
  const code = maskComments(text);
  const key = new RegExp(String.raw`^\s*(['"]?)${name}\1\s*(:\s*|$)`);
  for (const { start, end } of itemsOf(maskCode(text), object.start, object.end)) {
    const property = code.slice(start, end);
    const found = key.exec(property);
    if (found !== null) {
      return { start: start + found[0].length, end: start + property.trimEnd().length };
    }
  }
  return null;
}

/** Whether something is spread into the object after one of the options, which can replace it. */
function hasSpreadAfterOption(text: string, object: Span): boolean {
  const masked = maskCode(text);
  const spreads = itemsOf(masked, object.start, object.end).filter(({ start, end }) =>
    masked.slice(start, end).trimStart().startsWith('...'),
  );
  return options.some(({ name }) => {
    const value = valueOf(text, object, name);
    return value !== null && spreads.some(({ start }) => start >= value.end);
  });
}

/** What an option's value is during a capture; null for a switch of the app's own. */
function duringCapture(value: string): boolean | null {
  const [, not = '', name = ''] =
    /^(!?)\s*(true|false|__DEV__|isTargus(?:\(\))?)$/.exec(value) ?? [];
  if (name === '') return null;
  // The app is a Release build, where `__DEV__` is false.
  return (name === 'true' || name.startsWith('isTargus')) === (not === '');
}

/** The one call of `getStorybookUI`: its object of options, or null for a file that has no such. */
function findOptions(masked: string): Span | 'none' | null {
  const [call, ...others] = [...masked.matchAll(/\bgetStorybookUI\s*\(\s*/g)];
  if (call === undefined || others.length > 0) return null;
  const start = call.index + call[0].length;
  if (masked.charAt(start) === ')') return 'none';
  if (masked.charAt(start) !== '{') return null;
  const end = closingBracket(masked, start);
  return end === -1 ? null : { start, end };
}

/**
 * Whether a variable of the build decides `value` that targus does not set, as in an app that is set up
 * for Chromatic. Not when the same one opens the channel: that is a capture mode of the app's own.
 */
function isLeftToAnother(text: string, object: Span, value: string): boolean {
  const code = maskComments(text);
  const decided = decidedBy(code, value);
  const variable = variableIn(decided);
  if (variable === null || /targus/i.test(decided)) return false;
  const channel = valueOf(text, object, 'enableWebsockets');
  const source = channel === null ? '' : text.slice(channel.start, channel.end);
  return variableIn(decidedBy(code, source)) !== variable;
}

/** What an option has to be in place of `value`; null when that suits a capture already. */
function corrected(
  text: string,
  object: Span,
  { name, on }: (typeof options)[number],
  value: string,
  isTargus: string,
): string | null {
  if (duringCapture(value) === !on) return on ? isTargus : `!${isTargus}`;
  if (name !== 'onDeviceUI' || !isLeftToAnother(text, object, value)) return null;
  return `!${isTargus} && ${/\|\||\?/.test(value) ? `(${value})` : value}`;
}

/** `text` with every option of the object at `object` set for a capture. */
function setOptions(text: string, object: Span, isTargus: string): string {
  let edited = text;
  let close = object.end;
  const missing: string[] = [];
  for (const option of options) {
    const current = { start: object.start, end: close };
    const value = valueOf(edited, current, option.name);
    if (value === null) {
      missing.push(`${option.name}: ${option.on ? isTargus : `!${isTargus}`},`);
      continue;
    }
    const source = edited.slice(value.start, value.end);
    const right = corrected(edited, current, option, source, isTargus);
    if (right === null) continue;
    edited = edited.slice(0, value.start) + right + edited.slice(value.end);
    close = closingBracket(maskCode(edited), object.start);
  }
  if (missing.length === 0) return edited;
  // After the last option, so that a spread before them does not win.
  const inside = maskCode(edited)
    .slice(object.start + 1, close)
    .trimEnd();
  const comma = inside.trim() === '' || inside.endsWith(',') ? '' : ',';
  const end = object.start + 1 + inside.length;
  const rest = edited.slice(end, close).trimEnd();
  const lines = missing.map((line) => `\n  ${line}`).join('');
  return `${edited.slice(0, end)}${comma}${rest}${lines}\n${edited.slice(close)}`;
}

/** How the file spells `isTargus`: its own constant, or the function of the package. Null if else. */
function spelling(text: string): 'isTargus' | 'isTargus()' | null {
  const code = maskComments(text);
  const constant = /\b(?:const|let|var)\s+isTargus\b[^=]*=(?!>)\s*([^\n]*)/.exec(code);
  if (constant !== null) return /=>|\bfunction\b/.test(constant[1] ?? '') ? null : 'isTargus';
  const imported = /\bimport\s*\{[^}]*\bisTargus\b[^}]*\}\s*from\s*['"]([^'"]+)/.exec(code)?.[1];
  const declared = /\bfunction\s+isTargus\b|\bisTargus\s+from\b|\bisTargus\b[^{}\n]*\}\s*=/.test(
    code,
  );
  const isOther = declared || (imported !== undefined && imported !== '@targus/react-native');
  return isOther ? null : 'isTargus()';
}

/**
 * A Storybook entry file whose `getStorybookUI` options suit a capture whenever targus launched
 * the app. Null when the file is written in a way this does not know; the same text when it is
 * right already.
 */
export function addCaptureMode(text: string): string | null {
  const found = findOptions(maskCode(text));
  const isTargus = spelling(text);
  if (found === null || isTargus === null) return null;
  const open = found === 'none' ? /\bgetStorybookUI\s*\(\s*/.exec(maskCode(text)) : null;
  const start = open === null ? 0 : open.index + open[0].length;
  const withObject = found === 'none' ? insertAt(text, start, '{}') : text;
  const object = found === 'none' ? { start, end: start + 1 } : found;
  const edited = setOptions(withObject, object, isTargus);
  if (edited === withObject) return text;
  if (hasSpreadAfterOption(withObject, object)) return null;
  return isTargus === 'isTargus' ? edited : addImport(edited, 'isTargus', '@targus/react-native');
}

/** Where the app connects to, as the entry file says it, and what it turns the channel on with. */
export interface ChannelOptions {
  /** A `port` written as a number. */
  readonly port: number | null;
  /** A `host` that is not this Mac. */
  readonly host: string | null;
  /** The switch of the app's own in `enableWebsockets`: a variable of the build, or its source. */
  readonly ownSwitch: { readonly variable: string | null; readonly source: string } | null;
  /** Whether nothing but `isTargus()` turns the channel on, which is never true on Android. */
  readonly isIosOnly: boolean;
}

/** This Mac, also as what is left when a variable that only Chromatic sets is not there. */
const thisMac = /^(?:process\.env\.\w+\s*(?:\|\||\?\?)\s*)?['"`](?:localhost|127\.0\.0\.1)['"`]$/;

const goesOn = /(?:\|\||&&|[?:(])\s*$/;
const isGoneOnWith = /^\s*(?:\|\||&&|[?:.)])/;

/** The expression at the start of `text`: up to a semicolon, or the end of a line that ends it. */
function expressionIn(text: string): string {
  const lines = (text.split(';')[0] ?? '').split('\n');
  const last = lines.findIndex(
    (line, at) =>
      line.trim() !== '' && !goesOn.test(line) && !isGoneOnWith.test(lines[at + 1] ?? ''),
  );
  return lines
    .slice(0, last + 1)
    .join('\n')
    .trim();
}

/** What decides `value`: itself, or what a constant of the file that it names is set to. */
function decidedBy(text: string, value: string): string {
  const constant = /^!?\s*(\w+)$/.exec(value)?.[1];
  const declared = new RegExp(String.raw`\b(?:const|let|var)\s+${constant ?? '-'}\b[^=]*=([^]*)`);
  const set = declared.exec(text)?.[1];
  return set === undefined ? value.trim() : expressionIn(set);
}

const variableIn = (source: string): string | null =>
  /\bprocess\.env\.(\w+)/.exec(source)?.[1] ?? null;

/** What turns the channel on, from the value of `enableWebsockets`. */
function readSwitch(text: string, source: string): Pick<ChannelOptions, 'ownSwitch' | 'isIosOnly'> {
  const decided = decidedBy(maskComments(text), source);
  // With `isTargus() ||` before it, a variable is for Android alone.
  const isKnown =
    /^(?:!?__DEV__|true|false)$/.test(source) ||
    /^(?:!!|\()*isTargus\(\)\)*\s*(?:\|\||$)/.test(decided);
  return {
    ownSwitch: isKnown ? null : { variable: variableIn(decided), source },
    isIosOnly: /^(?:!!|\()*isTargus\(\)\)*$/.test(decided),
  };
}

/** What the entry file says of the channel; null when it cannot be read. */
export function channelOptions(text: string): ChannelOptions | null {
  const object = findOptions(maskCode(text));
  if (object === null) return null;
  const read = (name: string): string | null => {
    const span = object === 'none' ? null : valueOf(text, object, name);
    // `{ port }` alone has no value of its own.
    return span === null ? null : text.slice(span.start, span.end) || name;
  };
  const port = /^\d+$/.exec(read('port') ?? '')?.[0];
  const host = read('host');
  const source = read('enableWebsockets');
  return {
    port: port === undefined ? null : Number(port),
    host: host === null || thisMac.test(host) ? null : host,
    ...(source === null ? { ownSwitch: null, isIosOnly: false } : readSwitch(text, source)),
  };
}
