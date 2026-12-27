import {
  addImport,
  appendToList,
  closingBracket,
  insertAt,
  itemsOf,
  maskCode,
  type Span,
} from './source-text.ts';

/** A `decorators` list: in the preview's object, or an export of its own. */
const decoratorList = /\bdecorators\s*(?::\s*\[|(?::[^=;,{}]*)?=\s*\[)/g;
/** Where the preview's object opens. */
const previewObject =
  /\bconst\s+preview\b[^=]*=\s*\{|\bexport\s+default\s*\{|\bdefinePreview\(\s*\{/g;

/** The preview's object in masked code, by its brackets; null when there is not just one. */
function findPreview(masked: string): Span | null {
  const [object, ...others] = [...masked.matchAll(previewObject)];
  if (object === undefined || others.length > 0) return null;
  const start = object.index + object[0].length - 1;
  const end = closingBracket(masked, start);
  return end === -1 ? null : { start, end };
}

/** Whether something is spread into the preview after `index`, which can replace its decorators. */
function hasSpreadAfter(masked: string, index: number): boolean {
  const object = findPreview(masked);
  if (object === null || index < object.start || index > object.end) return false;
  return itemsOf(masked, object.start, object.end).some(
    ({ start, end }) => start > index && masked.slice(start, end).trimStart().startsWith('...'),
  );
}

/** Where a file uses the decorator, under the name it is imported as, its import apart. */
function usesOf(masked: string): number[] {
  const name = /\bwithTargus\s+as\s+(\w+)/.exec(masked)?.[1] ?? 'withTargus';
  const code = masked.replace(/^import\b[^;'"]*/gm, (line) => line.replace(/[^\n]/g, ' '));
  return [...code.matchAll(new RegExp(String.raw`\b${name}\b`, 'g'))].map(({ index }) => index);
}

/** Whether the list at `index` belongs to something in the preview, such as its parameters. */
function isNested(masked: string, index: number): boolean {
  const object = findPreview(masked);
  if (object === null || index < object.start || index > object.end) return false;
  return !itemsOf(masked, object.start, object.end).some(
    ({ start, end }) => index < end && index >= start && masked.slice(start, index).trim() === '',
  );
}

/** Whether a preview file uses the decorator, in a list that nothing replaces. */
export function hasDecorator(text: string): boolean {
  const masked = maskCode(text);
  return usesOf(masked).some((index) => !hasSpreadAfter(masked, index));
}

/** `text` with a `decorators` list at the start of the preview's object. */
function addList(text: string, masked: string): string | null {
  const object = findPreview(masked);
  // What is spread into it may have decorators of its own, which the list would replace.
  if (object === null || hasSpreadAfter(masked, object.start)) return null;
  const inside = object.start + 1;
  const newline = /^[ \t]*\n/.test(masked.slice(inside)) ? '' : '\n';
  return insertAt(text, inside, `\n  decorators: [withTargus],${newline}`);
}

/**
 * A preview file with `withTargus` as its last decorator, which makes it the outermost, so that it
 * also catches what the others throw. Null when the file is written in a way this does not know.
 */
export function addDecorator(text: string): string | null {
  if (hasDecorator(text)) return text;
  const masked = maskCode(text);
  const [list, ...others] = [...masked.matchAll(decoratorList)];
  let edited: string | null = null;
  if (usesOf(masked).length > 0) return null;
  if (list === undefined) {
    if (!/\bdecorators\b/.test(masked)) edited = addList(text, masked);
  } else if (
    others.length === 0 &&
    !isNested(masked, list.index) &&
    !hasSpreadAfter(masked, list.index)
  ) {
    edited = appendToList(text, masked, list.index + list[0].length - 1, 'withTargus');
  }
  return edited === null ? null : addImport(edited, 'withTargus', '@targus/react-native');
}
