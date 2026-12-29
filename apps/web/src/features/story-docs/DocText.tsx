import type { ReactElement, ReactNode } from 'react';

import { type DocBlock, docBlocks } from './doc-blocks.ts';

/** Code, bold text, and a link to the web. Any other address is left as text. */
const marks = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(marks)) {
    const [whole, code, bold, label = '', href] = match;
    parts.push(text.slice(end, match.index));
    end = match.index + whole.length;
    const key = match.index;
    if (code !== undefined) parts.push(<code key={key}>{code}</code>);
    else if (bold !== undefined) parts.push(<strong key={key}>{inline(bold)}</strong>);
    else {
      parts.push(
        <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow">
          {inline(label)}
        </a>,
      );
    }
  }
  return [...parts, text.slice(end)];
}

function Block({ block }: { readonly block: DocBlock }): ReactElement {
  if (block.kind === 'list') {
    const List = block.ordered ? 'ol' : 'ul';
    return (
      <List>
        {block.items.map((item, place) => (
          <li key={place}>{inline(item)}</li>
        ))}
      </List>
    );
  }
  const text = block.lines.join('\n');
  if (block.kind === 'code') return <pre>{text}</pre>;
  return <p>{block.kind === 'heading' ? <strong>{inline(text)}</strong> : inline(text)}</p>;
}

/**
 * A description from the source, which is Markdown. What descriptions use of it is shown as such,
 * and the rest as it was written. It is never read as HTML.
 */
export function DocText({ text }: { readonly text: string }): ReactElement {
  return (
    <>
      {docBlocks(text).map((block, place) => (
        <Block key={place} block={block} />
      ))}
    </>
  );
}
