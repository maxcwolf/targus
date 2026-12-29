import { appendToList, closingBracket, insertAt, maskCode } from './source-text.ts';

// What lets `targus run --only-changed` tell which stories a change can affect (ADR 0064): the
// bundler writes the list of bundled files, for which its config needs one line on each platform.

/** Whether a Metro config writes the list. */
export const listsMetroModules = (text: string): boolean =>
  /\bwithTargusMetro\s*\(/.test(maskCode(text));

/** Whether a Storybook `main` file has the addon that writes it, by its name or its path. */
export const listsWebModules = (text: string): boolean =>
  /['"]@targus\/cli['"]|targus[^'"]*\/storybook\/preset/.test(text);

/** Where the statement that begins at `start` ends in masked code, or -1 when that is not clear. */
function endOfStatement(masked: string, start: number): number {
  for (let index = start; index < masked.length; index += 1) {
    const char = masked.charAt(index);
    if (char === ';') return index;
    if ('([{'.includes(char)) {
      index = closingBracket(masked, index);
      if (index === -1) return -1;
    } else if (char === '\n') {
      // Without a semicolon it can end here only when nothing follows.
      return masked.slice(index).trim() === '' ? index : -1;
    }
  }
  return masked.length;
}

/**
 * A `metro.config.js` whose exported config is wrapped in `withTargusMetro`, outside everything
 * else. Null when the export is not one plain `module.exports = …`.
 */
export function addMetroList(text: string): string | null {
  if (listsMetroModules(text)) return text;
  const masked = maskCode(text);
  const [found, ...others] = [...masked.matchAll(/^module\.exports\s*=\s*/gm)];
  if (found === undefined || others.length > 0) return null;
  const start = found.index + found[0].length;
  const end = endOfStatement(masked, start);
  if (end === -1 || masked.slice(start, end).trim() === '') return null;
  const wrapped = `${text.slice(0, start)}withTargusMetro(${text.slice(start, end)})${text.slice(end)}`;
  const line = "const { withTargusMetro } = require('@targus/react-native/metro');\n";
  const requires = [...masked.matchAll(/^const\b[^\n]*\brequire\([^\n]*\)[^\n]*\n/gm)].at(-1);
  // Never below the export, and at the top of a file that requires nothing in this way.
  const isAbove = requires !== undefined && requires.index < found.index;
  return insertAt(wrapped, isAbove ? requires.index + requires[0].length : 0, line);
}

/** A web Storybook's `main` file with `@targus/cli` in its one list of addons. Null when unsure. */
export function addWebList(text: string): string | null {
  if (listsWebModules(text)) return text;
  const masked = maskCode(text);
  const [list, ...others] = [...masked.matchAll(/\baddons\s*:\s*\[/g)];
  if (list === undefined || others.length > 0) return null;
  return appendToList(text, masked, list.index + list[0].length - 1, "'@targus/cli'");
}
