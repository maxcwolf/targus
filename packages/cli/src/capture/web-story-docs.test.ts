import { describeStory, displayValue } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { evaluate } from './evaluate.fake.ts';
import { inPage } from './in-page.ts';
import type { PreparedStory } from './web-preview-scripts.ts';
import { readStoryDocs, toMarked, type StoryDocs } from './web-story-docs.ts';

/** The page of a preview whose store has `story`. */
const pageOf = (story: PreparedStory) => ({
  __targus: { store: () => ({ loadStory: () => Promise.resolve(story) }) },
});

const read = (win: unknown) =>
  evaluate(inPage(readStoryDocs, toMarked, 'a--b'), win) as Promise<StoryDocs | null>;

describe('toMarked', () => {
  it('writes what JSON lacks as Storybook’s channel does', () => {
    const icon = Object.assign(() => undefined, { displayName: 'Icon' });
    const values = {
      ...{ none: undefined, empty: null, text: 'a', yes: true, size: 3, share: NaN, big: 12n },
      ...{ at: new Date(0), kind: Symbol('kind'), odd: Symbol(), icon },
      onPress: () => undefined,
      list: [1, undefined],
    };
    expect(toMarked(() => values)).toEqual({
      ...{ none: '_undefined_', empty: null, text: 'a', yes: true, size: 3 },
      ...{ share: '_NaN_', big: '_bigint_12', at: '_date_1970-01-01T00:00:00.000Z' },
      ...{ kind: '_symbol_kind', odd: '_symbol_', icon: '_function_Icon|' },
      onPress: '_function_onPress|',
      list: [1, '_undefined_'],
    });
  });

  it('ends for a value that contains itself, many times over', () => {
    const node: Record<string, unknown> = {};
    for (const key of ['a', 'b', 'c', 'd']) node[key] = node;
    expect(JSON.stringify(toMarked(() => node)).length).toBeLessThan(100_000);
  });
});

describe('toMarked and the objects JSON would get wrong', () => {
  const shown = (value: unknown): string =>
    displayValue(JSON.parse(JSON.stringify(toMarked(() => value))));

  it('writes them as a device does', () => {
    class Money {
      amount = 1;
    }
    expect(shown(/a|b/gi)).toBe('/a|b/gi');
    expect(shown(new URL('https://example.org/a'))).toBe('"https://example.org/a"');
    expect(shown(new TypeError('no net'))).toBe('TypeError: no net');
    expect(shown(new Map([['a', 1]]))).toBe('Map { … }');
    expect(shown(new Set(['x']))).toBe('Set { … }');
    expect(shown(new Money())).toBe('Money { amount: 1 }');
    expect(shown(Object.create(null))).toBe('{}');
  });

  it('loses only the part that throws', () => {
    const form = {
      name: 'a',
      get value(): string {
        throw new Error('detached');
      },
    };
    const toJSON = (): never => {
      throw new Error('no JSON');
    };
    expect(shown({ form, date: { toJSON }, label: 'Save' })).toBe(
      '{ form: { name: "a", value: … }, date: …, label: "Save" }',
    );
  });
});

describe('readStoryDocs', () => {
  it('reads, in the page, what describes the story', async () => {
    const docs = await read(
      pageOf({
        parameters: { docs: { description: { story: 'At rest' } } },
        argTypes: { onPress: { type: { name: 'function', required: true } } },
        initialArgs: { onPress: () => undefined, label: 'Save' },
        playFunction: () => undefined,
      }),
    );
    // As it leaves a real page.
    const { payload, hasPlay } = JSON.parse(JSON.stringify(docs)) as StoryDocs;
    expect(hasPlay).toBe(true);
    expect(describeStory(payload)).toMatchObject({
      component: { description: null, props: [{ name: 'onPress', type: 'function' }] },
      description: 'At rest',
      args: [
        { name: 'onPress', value: 'function onPress' },
        { name: 'label', value: '"Save"' },
      ],
    });
  });

  it('takes the description from the source of the component, unless the story file has one', async () => {
    const docs = { extractComponentDescription: () => 'From the source' };
    const component = () => undefined;
    const fromSource = await read(pageOf({ component, parameters: { docs } }));
    expect(describeStory(fromSource?.payload).component.description).toBe('From the source');

    const description = { component: 'From the story file' };
    const written = await read(
      pageOf({ component, parameters: { docs: { ...docs, description } } }),
    );
    expect(describeStory(written?.payload).component.description).toBe('From the story file');
    const bare = await read(pageOf({ parameters: { docs } }));
    expect(describeStory(bare?.payload).component.description).toBeNull();
  });
});

describe('readStoryDocs when something is wrong', () => {
  it('keeps the rest when the description of the component, or an arg, cannot be read', async () => {
    const extractComponentDescription = (): never => {
      throw new Error('no docgen');
    };
    const initialArgs = {
      label: 'Save',
      get form(): string {
        throw new Error('detached');
      },
    };
    const parameters = { docs: { extractComponentDescription } };
    const docs = await read(pageOf({ component: () => undefined, parameters, initialArgs }));
    expect(describeStory(docs?.payload)).toMatchObject({
      component: { description: null },
      args: [
        { name: 'label', value: '"Save"' },
        { name: 'form', value: '…' },
      ],
    });
  });

  it('answers null without a story store', async () => {
    await expect(read({})).resolves.toBeNull();
    await expect(read({ __targus: { store: () => undefined } })).resolves.toBeNull();
  });
});
