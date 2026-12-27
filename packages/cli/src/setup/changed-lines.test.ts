import { describe, expect, it } from 'vitest';

import { changedLines } from './changed-lines.ts';

describe('changedLines', () => {
  it('shows a replaced line and an added one, and nothing else', () => {
    expect(changedLines('a\nlist: [x],\nb\n', 'new\na\nlist: [x, y],\nb\n')).toEqual([
      '+ new',
      '- list: [x],',
      '+ list: [x, y],',
    ]);
  });

  it('shows what is added at the end, and nothing for equal texts', () => {
    expect(changedLines('a', 'a\nb')).toEqual(['+ b']);
    expect(changedLines('a\nb', 'a\nb')).toEqual([]);
  });
});
