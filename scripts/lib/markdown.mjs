// @ts-check
// What scripts/docs.test.mjs reads in the Markdown files of the docs.

const fence = /^( *)```(\w*)[^\n]*\n([\s\S]*?)^\1```$/gm;

/**
 * The fenced blocks, without the indentation of a block in a list.
 * @param {string} markdown
 * @returns {{ language: string, text: string }[]}
 */
export function codeBlocks(markdown) {
  return [...markdown.matchAll(fence)].map(([, indent = '', language = '', text = '']) => ({
    language,
    text: text.replaceAll(new RegExp(`^${indent}`, 'gm'), ''),
  }));
}

/**
 * The text outside the fenced blocks and the HTML comments.
 * @param {string} markdown
 */
const prose = (markdown) => markdown.replace(fence, '').replace(/<!--[\s\S]*?-->/g, '');

/**
 * What the code spans of the text hold.
 * @param {string} markdown
 * @returns {string[]}
 */
export function codeSpans(markdown) {
  return [...prose(markdown).matchAll(/(`+)(.+?)\1/g)].map(([, , text = '']) => text.trim());
}

/**
 * Where the links go.
 * @param {string} markdown
 * @returns {string[]}
 */
export function linkTargets(markdown) {
  const text = prose(markdown).replace(/(`+).+?\1/g, 'code');
  return [...text.matchAll(/\]\(([^()\s]+)\)/g)].map(([, target = '']) => target);
}

/**
 * The anchors GitHub gives the headings.
 * @param {string} markdown
 * @returns {Set<string>}
 */
export function anchors(markdown) {
  const text = markdown.replace(fence, '');
  /** @type {Set<string>} */
  const found = new Set();
  for (const [, heading = ''] of text.matchAll(/^#{1,6} +(.+?) *$/gm)) {
    const plain = heading.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    const slug = plain
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-');
    let anchor = slug;
    for (let copy = 1; found.has(anchor); copy += 1) anchor = `${slug}-${String(copy)}`;
    found.add(anchor);
  }
  return found;
}
