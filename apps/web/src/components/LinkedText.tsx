import type { ReactElement } from 'react';

import { splitLinks } from './links.ts';

/**
 * What somebody wrote, as they typed it: plain text, whose web addresses are links. The page they
 * lead to is not told where they were, and cannot reach this one.
 */
export function LinkedText({ text }: { readonly text: string }): ReactElement {
  return (
    <>
      {splitLinks(text).map((part, index) =>
        part.href === null ? (
          part.text
        ) : (
          <a key={index} href={part.href} target="_blank" rel="noopener noreferrer nofollow">
            {part.text}
          </a>
        ),
      )}
    </>
  );
}
