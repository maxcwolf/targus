import { expect, it } from 'vitest';

import { statusBarTime } from './status-bar-time.adapter.ts';

it('gives an iPad a day too, in the time zone of the Mac', () => {
  expect(statusBarTime(false)).toBe('9:41');
  expect(statusBarTime(true, 360)).toBe('2007-01-09T09:41:00.000-06:00');
  expect(statusBarTime(true, -330)).toBe('2007-01-09T09:41:00.000+05:30');
  expect(statusBarTime(true, 0)).toBe('2007-01-09T09:41:00.000+00:00');
  expect(statusBarTime(true)).toMatch(/^2007-01-09T09:41:00\.000[+-]\d\d:\d\d$/);
});
