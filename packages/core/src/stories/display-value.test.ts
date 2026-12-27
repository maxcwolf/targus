import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { maxDisplayValueLength } from '../contracts/story-details.ts';
import { displayValue, isTelejsonMark } from './display-value.ts';

describe('displayValue', () => {
  it.each([
    ['Save', '"Save"'],
    ['', '""'],
    [3, '3'],
    [false, 'false'],
    [null, 'null'],
    [undefined, 'undefined'],
    [[], '[]'],
    [{}, '{}'],
    [
      { id: 1, tags: ['new', null], 'data-id': 'a' },
      '{ id: 1, tags: ["new", null], "data-id": "a" }',
    ],
  ])('writes %j as %s', (value, text) => {
    expect(displayValue(value)).toBe(text);
  });

  it.each([
    ['_undefined_', 'undefined'],
    ['_function_onPress|function onPress() {}', 'function onPress'],
    ['_function_|() => {}', 'function'],
    ['_date_2026-01-02T03:04:05.000Z', '2026-01-02T03:04:05.000Z'],
    ['_regexp_gi|a|b', '/a|b/gi'],
    ['_symbol_kind', 'Symbol(kind)'],
    ['_gsymbol_kind', 'Symbol(kind)'],
    ['_bigint_-12', '-12'],
    ['_NaN_', 'NaN'],
    ['_-Infinity_', '-Infinity'],
    ['[Object]', '…'],
    ['[Array(3)]', '…'],
  ])('reads the mark %s', (value, text) => {
    expect(displayValue(value)).toBe(text);
  });
});

describe('displayValue of objects', () => {
  it('names a React element, and an instance of a class', () => {
    const element = (type: unknown) => ({ $$typeof: '_gsymbol_react.transitional.element', type });
    expect(displayValue(element('_function_Icon|'))).toBe('<Icon />');
    expect(displayValue(element('View'))).toBe('<View />');
    expect(displayValue(element('_function_|'))).toBe('<… />');
    expect(displayValue(element('_symbol_react.fragment'))).toBe('<… />');
    expect(displayValue(element(undefined))).toBe('<… />');
    expect(displayValue({ $$typeof: 'price', amount: 1 })).toBe('{ $$typeof: "price", amount: 1 }');
    const money = { __isClassInstance__: true, __className__: 'Money' };
    expect(displayValue({ ...money, amount: 1 })).toBe('Money { amount: 1 }');
  });

  it('does not say that an object is empty when its content was not sent', () => {
    const map = { __isClassInstance__: true, __className__: 'Map' };
    expect(displayValue(map)).toBe('Map { … }');
    expect(displayValue({ rows: map })).toBe('{ rows: Map { … } }');
  });

  it('shows of an error its name and message, and never its stack', () => {
    const errorProperties = { name: 'TypeError', message: 'no net', stack: 'at /home/ada/a.ts:1' };
    const error = { __isConvertedError__: true, errorProperties };
    expect(displayValue(error)).toBe('TypeError: no net');
    expect(displayValue({ error })).toBe('{ error: TypeError: no net }');
    const silent = { __isConvertedError__: true, errorProperties: { name: 'Error', message: '' } };
    expect(displayValue(silent)).toBe('Error');
    expect(displayValue({ __isConvertedError__: true, errorProperties: '[Object]' })).toBe('Error');
  });

  it('follows a reference to an object sent earlier in the message', () => {
    const payload = { first: { name: 'Ada' }, second: '_duplicate_["args","0","first"]' };
    expect(displayValue(payload.second, payload)).toBe('{ name: "Ada" }');
    expect(displayValue('_duplicate_["args","0","gone"]', payload)).toBe('undefined');
    expect(displayValue('_duplicate_?', payload)).toBe('undefined');
    expect(displayValue('_duplicate_7', payload)).toBe('undefined');
  });
});

describe('isTelejsonMark', () => {
  it('tells what stands for something else from text', () => {
    expect(isTelejsonMark('_date_2026-01-02T03:04:05.000Z')).toBe(true);
    expect(isTelejsonMark('_NaN_')).toBe(true);
    for (const text of ['Save', '_private_', '_NaN_s', 'a _date_ in it', '_other_x', 7, null]) {
      expect(isTelejsonMark(text)).toBe(false);
    }
  });
});

describe('displayValue of too much', () => {
  it('ends for a value that contains itself', () => {
    const list = ['_duplicate_["args","0"]'];
    const pair = { a: '_duplicate_["args","0"]', b: '_duplicate_["args","0"]' };
    const loop = '_duplicate_["args","0"]';
    expect(displayValue(list)).toMatch(/^\[{100,}…/);
    expect(displayValue(pair)).toHaveLength(maxDisplayValueLength);
    expect(displayValue(loop)).toBe('undefined');
  });

  it('cuts what is long, however it is long, and says so', () => {
    const long = 'x'.repeat(1000);
    const cut = `"${'x'.repeat(maxDisplayValueLength - 2)}…`;
    expect(displayValue(long)).toBe(cut);
    expect(displayValue(Array.from({ length: 100_000 }, (_, index) => index))).toMatch(/…$/);
  });

  it('is never longer than the contract allows, nor empty', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const { length } = displayValue(value);
        expect(length).toBeGreaterThan(0);
        expect(length).toBeLessThanOrEqual(maxDisplayValueLength);
      }),
    );
  });
});
