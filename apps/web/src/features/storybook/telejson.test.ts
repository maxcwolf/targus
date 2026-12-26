import { describe, expect, it } from 'vitest';

import { Mark, telejsonReader, toTelejson } from './telejson.ts';

describe('telejsonReader', () => {
  const message = { event: { args: [{ options: ['a', 'b'], '': 'empty' }] } };
  const read = telejsonReader(message);

  it('reads what JSON has no word for, and leaves every other value alone', () => {
    expect(read('_undefined_')).toBeUndefined();
    expect(read('plain')).toBe('plain');
    expect(read(0)).toBe(0);
    expect(read(null)).toBeNull();
  });

  it.each([
    ['_date_2026-12-26T10:00:00.000Z', '2026-12-26T10:00:00.000Z'],
    ['_regexp_gi|a|b+', '/a|b+/gi'],
    ['_function_onPress|() => alert(1)', 'function onPress'],
    ['_function_|() => 1', 'function'],
    ['_symbol_size', 'Symbol(size)'],
    ['_gsymbol_size', 'Symbol(size)'],
    ['_bigint_12', '12'],
    ['_-Infinity_', '-Infinity'],
    ['_NaN_', 'NaN'],
  ])('knows %s from text, and has words for it', (mark, text) => {
    expect(read(mark)).toEqual(new Mark(text));
  });

  it('leaves text alone that only looks a little like a mark', () => {
    for (const text of ['_private_', '_NaN_s', 'a _date_ in it', '_other_x']) {
      expect(read(text)).toBe(text);
    }
  });

  it('follows the mark of an object that was written before', () => {
    expect(read('_duplicate_["event","args","0","options"]')).toEqual(['a', 'b']);
    expect(read('_duplicate_[]')).toBe(message);
  });

  it('finds nothing for a mark that leads nowhere, or out of the message', () => {
    for (const path of [
      '["event","nope","x"]',
      '["__proto__"]',
      '["constructor"]',
      '[0]',
      '{',
      '7',
    ])
      expect(read(`_duplicate_${path}`)).toBeUndefined();
  });
});

describe('toTelejson', () => {
  it('keeps an arg that is unset, which plain JSON would leave out', () => {
    expect(toTelejson({ size: undefined, label: 'x' })).toBe('{"size":"_undefined_","label":"x"}');
  });
});
