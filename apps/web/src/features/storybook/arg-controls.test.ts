import { describe, expect, it } from 'vitest';

import { argRows, valueText } from './arg-controls.ts';
import { telejsonReader } from './telejson.ts';

const read = telejsonReader({ shared: ['s', 'l'] });

/** The control an arg gets, by its arg type and its value; read-only without a row of its own. */
function control(argType: unknown, value?: unknown): unknown {
  const [row] = argRows({ arg: argType }, value === undefined ? {} : { arg: value }, read);
  return row?.control ?? { kind: 'none' };
}

describe('argRows', () => {
  it('has a row per arg in the order given, with the value it has now', () => {
    const argTypes = { label: { control: { type: 'text' } }, onPress: {} };
    expect(argRows(argTypes, { label: 'Go', extra: 1 }, read)).toEqual([
      { name: 'label', control: { kind: 'text' }, value: 'Go' },
    ]);
  });

  it('leaves out an arg that has neither a value nor a way to give it one', () => {
    expect(argRows({ icon: {}, onPress: { control: false } }, { icon: 'star' }, read)).toEqual([
      { name: 'icon', control: { kind: 'none' }, value: 'star' },
    ]);
  });

  it('knows each control, named on its own or in an object', () => {
    expect(control({ control: 'text' })).toEqual({ kind: 'text' });
    expect(control({ control: { type: 'boolean' } })).toEqual({ kind: 'boolean' });
    expect(control({ control: { type: 'range', min: 0, max: 9, step: 'x' } })).toEqual({
      kind: 'number',
      min: 0,
      max: 9,
      step: undefined,
    });
    const options = [
      { value: 's', label: 'Small' },
      { value: undefined, label: 'undefined' },
    ];
    const labels = { s: 'Small' };
    const listed = ['s', '_undefined_'];
    expect(control({ control: { type: 'select', labels }, options: listed })).toEqual({
      kind: 'select',
      options,
    });
    expect(control({ control: { type: 'inline-radio' }, options: [1, null] })).toEqual({
      kind: 'radio',
      options: [
        { value: 1, label: '1' },
        { value: null, label: 'null' },
      ],
    });
  });
});

describe('argRows at the edges', () => {
  it('finds options that another arg has listed before', () => {
    const argType = { control: 'select', options: '_duplicate_["shared"]' };
    expect(control(argType)).toMatchObject({ options: [{ value: 's' }, { value: 'l' }] });
  });

  it('edits the text of a node as text, and never what is not text', () => {
    expect(control({ control: { type: 'object' } }, 'Continue')).toEqual({ kind: 'text' });
    expect(control({ control: { type: 'object' } }, { a: 1 })).toEqual({ kind: 'none' });
    expect(control({ control: { type: 'text' } }, { $$typeof: 'x' })).toEqual({ kind: 'none' });
  });

  it.each(['_date_2026-01-02T03:04:05.000Z', '_regexp_i|a+', '_symbol_x', '_Infinity_'])(
    'does not take %s, which stands for something else, for text',
    (mark) => {
      for (const type of ['object', 'text']) {
        expect(control({ control: { type } }, read(mark))).toEqual({ kind: 'none' });
      }
    },
  );

  it('does not change what the story says is not to be changed', () => {
    const readOnly = { control: 'text', table: { readonly: true } };
    expect(control(readOnly, 'x')).toEqual({ kind: 'none' });
    expect(control({ control: { type: 'text', disable: true } }, 'x')).toEqual({ kind: 'none' });
  });

  it('only shows what it cannot send back as it was', () => {
    expect(control({ control: { type: 'date' } })).toEqual({ kind: 'none' });
    expect(control({ control: false })).toEqual({ kind: 'none' });
    expect(control({ control: 'select' })).toEqual({ kind: 'none' });
    expect(control({ control: 'select', options: [{ a: 1 }] })).toEqual({ kind: 'none' });
  });

  it('leaves out args hidden from the table and those that make no sense, and has an end', () => {
    expect(argRows({ a: { table: { disable: true } }, b: 7, c: null }, {}, read)).toEqual([]);
    const text = { control: 'text' };
    const many = Object.fromEntries(
      Array.from({ length: 5000 }, (_, i) => [`a${String(i)}`, text]),
    );
    expect(argRows(many, {}, read)).toHaveLength(200);
  });
});

describe('valueText', () => {
  it('is short, whatever the value', () => {
    expect(valueText(undefined)).toBe('–');
    expect(valueText('Go')).toBe('Go');
    expect(valueText({ a: [1] })).toBe('{"a":[1]}');
    expect(valueText('x'.repeat(5000))).toHaveLength(301);
    expect(valueText(read('_regexp_i|a+'))).toBe('/a+/i');
  });

  it('has words for a value too deep to be written out', () => {
    const deep: unknown = JSON.parse(`${'{"a":'.repeat(100_000)}0${'}'.repeat(100_000)}`);
    expect(valueText(deep)).toBe('(a value too deep to show)');
  });
});
