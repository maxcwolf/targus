import type { ReactElement } from 'react';

import { splitLinks } from './links.ts';

/**
 * A comment as it was typed: plain text, whose web addresses are links. The page they lead to is not
 * told where they were, and cannot reach this one.
 */
export function CommentText({ text }: { readonly text: string }): ReactElement {
  return (
    <p className="comment-text">
      {splitLinks(text).map((part, index) =>
        part.href === null ? (
          part.text
        ) : (
          <a key={index} href={part.href} target="_blank" rel="noopener noreferrer nofollow">
            {part.text}
          </a>
        ),
      )}
    </p>
  );
}
