/**
 * What `targus init` needs to edit a source file it did not write: enough to find one list or one
 * object, without a parser. Anything it is not sure of it leaves alone, for the user to do.
 */

const commentsAndStrings =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/g;

const blank = (text: string): string => text.replace(/[^\n]/g, ' ');

/** The same text, of the same length, with comments blanked out. */
export function maskComments(text: string): string {
  return text.replace(commentsAndStrings, (token) =>
    token.startsWith('/') ? blank(token) : token,
  );
}

/** The same text, of the same length, with comments and the insides of strings blanked out. */
export function maskCode(text: string): string {
  return maskComments(text).replace(
    commentsAndStrings,
    (token) => `${token[0]}${blank(token.slice(1, -1))}${token[0]}`,
  );
}

const closers: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' };

/**
 * Where the bracket opened at `open` closes in masked code, or -1. Also -1 when a bracket in between
 * closes another kind, such as one in a regular expression: then nothing here can be trusted.
 */
export function closingBracket(masked: string, open: number): number {
  const expected: string[] = [];
  for (let index = open; index < masked.length; index += 1) {
    const char = masked.charAt(index);
    const closer = closers[char];
    if (closer !== undefined) expected.push(closer);
    else if (')]}'.includes(char) && expected.pop() !== char) return -1;
    if (expected.length === 0) return index;
  }
  return -1;
}

export interface Span {
  readonly start: number;
  readonly end: number;
}

/** What stands between the commas of the list or object opened at `open` and closed at `close`. */
export function itemsOf(masked: string, open: number, close: number): Span[] {
  const items: Span[] = [];
  let start = open + 1;
  for (let index = start; index <= close; index += 1) {
    const char = masked.charAt(index);
    if (index === close || char === ',') {
      items.push({ start, end: index });
      start = index + 1;
    } else if (closers[char] !== undefined) {
      const end = closingBracket(masked, index);
      if (end !== -1) index = end;
    }
  }
  return items;
}

/** `text` with `insert` put in at `index`. */
export function insertAt(text: string, index: number, insert: string): string {
  return text.slice(0, index) + insert + text.slice(index);
}

/** The spaces the line `index` is on starts with. */
function indentAt(text: string, index: number): string {
  const line = text.slice(text.lastIndexOf('\n', index - 1) + 1);
  return /^[ \t]*/.exec(line)?.[0] ?? '';
}

/** `text` with `item` as the last one of the list opened at `open`; null when it does not close. */
export function appendToList(
  text: string,
  masked: string,
  open: number,
  item: string,
): string | null {
  const close = closingBracket(masked, open);
  if (close === -1) return null;
  const items = masked.slice(open + 1, close).trimEnd();
  if (items.trim() === '') return insertAt(text, open + 1, item);
  const end = open + 1 + items.length;
  const comma = items.endsWith(',') ? '' : ',';
  const lineEnd = masked.indexOf('\n', end);
  if (lineEnd === -1 || lineEnd > close) return insertAt(text, end, `${comma} ${item}`);
  // After a comment that may follow the last item on its line.
  const line = `\n${indentAt(text, end)}${item},`;
  return insertAt(insertAt(text, lineEnd, line), end, comma);
}

/** `text` with an import of `name` after its last import, or into the one of the same package. */
export function addImport(text: string, name: string, from: string): string {
  const existing = new RegExp(String.raw`^import\s*\{([^}]*)\}\s*from\s*(['"])${from}\2`, 'm').exec(
    text,
  );
  if (existing !== null) {
    const [whole, names = ''] = existing;
    if (names.split(',').some((known) => known.trim() === name)) return text;
    return text.replace(whole, whole.replace('{', `{ ${name},`));
  }
  const line = `import { ${name} } from '${from}';\n`;
  const imports = [...maskCode(text).matchAll(/^import\b[^'"]*(['"])[^'"]*\1[^\n]*\n/gm)];
  const last = imports.at(-1);
  return insertAt(text, last === undefined ? 0 : last.index + last[0].length, line);
}
