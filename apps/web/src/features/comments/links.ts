/** A stretch of a comment: text, or a link with the text it was written as. */
export interface TextPart {
  readonly text: string;
  readonly href: string | null;
}

/**
 * A web address in a comment: up to a space, a quote or an angle bracket, or a character that is not
 * seen or turns the direction of the text, with which an address could be made to look like another.
 */
const address = /https?:\/\/[^\s<>"\p{Cc}\p{Cf}]+/giu;

const count = (text: string, character: string): number => text.split(character).length - 1;

/** Without the punctuation that ends the sentence: "(see https://a.test/b)." is not about `b).`. */
function withoutTail(url: string): string {
  const last = url.at(-1) ?? '';
  const isPunctuation = ".,;:!?'*_]}".includes(last);
  const isUnopened = last === ')' && count(url, ')') > count(url, '(');
  return isPunctuation || isUnopened ? withoutTail(url.slice(0, -1)) : url;
}

/**
 * Where the address leads; null when it is not a link after all. One with a user name in it is not:
 * `https://github.com@evil.test` leads to evil.test.
 */
function hrefOf(text: string): string | null {
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  return url.username === '' && url.password === '' ? url.href : null;
}

/** The text of a comment, with its web addresses apart. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(address)) {
    const found = withoutTail(match[0]);
    const href = hrefOf(found);
    if (href === null) continue;
    if (match.index > end) parts.push({ text: text.slice(end, match.index), href: null });
    end = match.index + found.length;
    parts.push({ text: found, href });
  }
  if (end < text.length) parts.push({ text: text.slice(end), href: null });
  return parts;
}
