import { expect, it } from 'vitest';

import { storyGroups } from './story-groups.ts';

const story = (title: string, name: string) => ({ id: `${title}--${name}`, title, name });

it('keeps the neighbours of a title together, and a title that comes back apart', () => {
  const [a1, a2, b1, a3] = [story('A', '1'), story('A', '2'), story('B', '1'), story('A', '3')];

  expect(storyGroups([a1, a2, b1, a3])).toEqual([[a1, a2], [b1], [a3]]);
  expect(storyGroups([])).toEqual([]);
});
