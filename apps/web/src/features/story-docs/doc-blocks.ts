/** A block of a description, as far as descriptions use Markdown. Its text may have marks inside. */
export type DocBlock =
  | { readonly kind: 'paragraph' | 'heading' | 'code'; readonly lines: string[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: string[] };

const fence = /^\s*(?:```|~~~)/;
const heading = /^#{1,6}\s+(.+)$/;
const item = /^\s*(?:[-*+]|(\d+)[.)])\s+(.+)$/;

/** Adds an item to the list that is last, or starts one. */
function addItem(blocks: DocBlock[], ordered: boolean, text: string): DocBlock {
  const last = blocks.at(-1);
  if (last?.kind === 'list' && last.ordered === ordered) {
    last.items.push(text);
    return last;
  }
  const list: DocBlock = { kind: 'list', ordered, items: [text] };
  blocks.push(list);
  return list;
}

/** Text that goes on with the `open` block, or starts a paragraph. */
function addText(blocks: DocBlock[], open: DocBlock | null, line: string): DocBlock {
  if (open?.kind === 'list') {
    open.items.push(`${open.items.pop() ?? ''}\n${line.trim()}`);
    return open;
  }
  if (open !== null) {
    open.lines.push(line);
    return open;
  }
  const paragraph: DocBlock = { kind: 'paragraph', lines: [line] };
  blocks.push(paragraph);
  return paragraph;
}

/** Adds one line, and returns the block that the next one may go on with. */
function addLine(blocks: DocBlock[], open: DocBlock | null, line: string): DocBlock | null {
  const isFence = fence.test(line);
  if (open?.kind === 'code') return isFence ? null : addText(blocks, open, line);
  if (isFence) {
    const code: DocBlock = { kind: 'code', lines: [] };
    blocks.push(code);
    return code;
  }
  if (line.trim() === '') return null;
  const [, title] = heading.exec(line) ?? [];
  if (title !== undefined) {
    blocks.push({ kind: 'heading', lines: [title] });
    return null;
  }
  const [, number, text] = item.exec(line) ?? [];
  if (text !== undefined) return addItem(blocks, number !== undefined, text);
  return addText(blocks, open, line);
}

/** The blocks of a description: paragraphs, lists, headings and fenced code. */
export function docBlocks(text: string): DocBlock[] {
  const blocks: DocBlock[] = [];
  let open: DocBlock | null = null;
  for (const line of text.split(/\r?\n/)) open = addLine(blocks, open, line);
  return blocks;
}
