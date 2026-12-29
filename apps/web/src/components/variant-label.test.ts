import { expect, it } from 'vitest';

import { variantLabel } from './variant-label.ts';

it.each([
  ['default', 'Default'],
  ['ax5', 'Text size AX5'],
  ['dark', 'Dark'],
  ['dark-ax5', 'Dark · Text size AX5'],
  ['iPhone SE', 'iPhone SE'],
  ['right-to-left', 'right-to-left'],
  ['brand-b-light-xs', 'brand-b · Light · Text size XS'],
])('reads %s as %s', (variant, label) => {
  expect(variantLabel(variant)).toBe(label);
});
