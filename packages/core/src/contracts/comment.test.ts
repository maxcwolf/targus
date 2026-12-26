import { describe, expect, it } from 'vitest';

import { CommentRequest, maxCommentLength } from './comment.ts';

describe('CommentRequest', () => {
  const body = (text: string) => CommentRequest.safeParse({ body: text }).data?.body;

  it('keeps the text as it was written, but for the space around it', () => {
    expect(body('  <b>16px</b> & up\nplease \n')).toBe('<b>16px</b> & up\nplease');
  });

  it('refuses an empty text, one that is too long and one Postgres cannot store', () => {
    expect(body('x'.repeat(maxCommentLength))).toHaveLength(maxCommentLength);
    for (const text of ['', ' \n ', 'x'.repeat(maxCommentLength + 1), 'a\u0000b']) {
      expect(body(text)).toBeUndefined();
    }
  });
});
