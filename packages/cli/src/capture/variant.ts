import { sha256Hex } from './png.ts';

/** The variant of a story captured without modes (plan.md section 6). */
export const defaultVariant = 'default';

/** How a story and variant are named in summaries: the id, then `@` and the mode. */
export function variantLabel(id: string, variant: string): string {
  return variant === defaultVariant ? id : `${id}@${variant}`;
}

/** What a file name cannot hold on some system, and `%`, which writes those characters. */
// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const unsafe = /[\u0000-\u001f\u007f/\\:*?"<>|%]/g;

/** The longest stem, in bytes: a file name may be 255, and a suffix such as `.diff.png` follows. */
const maxStemBytes = 200;

/**
 * A label made safe for a file name. Unsafe characters are percent-encoded; a label that is too
 * long is cut and ends in a hash of the whole of it, so two of them never share a file.
 */
export function fileStem(label: string): string {
  const stem = label.replace(
    unsafe,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );
  if (Buffer.byteLength(stem) <= maxStemBytes) return stem;
  const hash = sha256Hex(Buffer.from(label)).slice(0, 16);
  let cut = '';
  for (const character of stem) {
    if (Buffer.byteLength(cut + character) > maxStemBytes - hash.length - 1) break;
    cut += character;
  }
  return `${cut}-${hash}`;
}
