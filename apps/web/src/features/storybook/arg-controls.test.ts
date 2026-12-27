import { describe, expect, it } from 'vitest';

import { argRows } from './arg-controls.ts';
import type { ArgRecord, Told } from './channel.ts';

const told = (values: ArgRecord): Told => ({ values, payload: { shared: ['s', 'l'] } });

/** The control an arg gets, by its arg type and its value; read-only without a row of its own. */
function control(argType: unknown, value?: unknown): unknown {
  const [row] = argRows(told({ arg: argType }), told(value === undefined ? {} : { arg: value }));
  return row?.control ?? { kind: 'none' };
}

describe('argRows', () => {
  it('has a row per arg in the order given, with the value it has now', () => {
    const argTypes = { label: { control: { type: 'text' } }, onPress: {} };
    expect(argRows(told(argTypes), told({ label: 'Go', extra: 1 }))).toEqual([
      { name: 'label', control: { kind: 'text' }, value: 'Go', text: '"Go"' },
    ]);
  });

  it('leaves out an arg that has neither a value nor a way to give it one', () => {
    expect(
      argRows(told({ icon: {}, onPress: { control: false } }), told({ icon: 'star' })),
    ).toEqual([{ name: 'icon', control: { kind: 'none' }, value: 'star', text: '"star"' }]);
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
    const argType = { control: 'select', options: '_duplicate_["event","args","0","shared"]' };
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
        expect(control({ control: { type } }, mark)).toEqual({ kind: 'none' });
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
    expect(argRows(told({ a: { table: { disable: true } }, b: 7, c: null }), told({}))).toEqual([]);
    const text = { control: 'text' };
    const many = Object.fromEntries(
      Array.from({ length: 5000 }, (_, i) => [`a${String(i)}`, text]),
    );
    expect(argRows(told(many), told({}))).toHaveLength(200);
  });
});

describe('argRows of what can only be looked at', () => {
  const textOf = (value: unknown, payload: unknown = {}): string | undefined => {
    const given = { values: { arg: value }, payload };
    return argRows(told({ arg: {} }), given)[0]?.text;
  };

  it('has the value in words, however long, deep or odd it is', () => {
    expect(textOf('Go')).toBe('"Go"');
    expect(textOf('_regexp_i|a+')).toBe('/a+/i');
    expect(textOf({ at: '_date_2026-01-15T16:12:00.000Z', sizes: [1] })).toBe(
      '{ at: 2026-01-15T16:12:00.000Z, sizes: [1] }',
    );
    expect(textOf('x'.repeat(5000))).toHaveLength(300);
    const deep: unknown = JSON.parse(`${'{"a":'.repeat(100_000)}0${'}'.repeat(100_000)}`);
    expect(textOf(deep)).toHaveLength(300);
  });

  it('finds what the message has written before', () => {
    const payload = { user: { name: 'Ada' } };
    const message = { from: '_duplicate_["event","args","0","user"]' };
    expect(textOf(message, payload)).toBe('{ from: { name: "Ada" } }');
  });
});
