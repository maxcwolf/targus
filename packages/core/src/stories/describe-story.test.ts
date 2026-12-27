import { describe, expect, it } from 'vitest';

import {
  BuildStories,
  maxDescriptionLength,
  maxDisplayValueLength,
  maxDocumentedProps,
} from '../contracts/story-details.ts';
import { describeStory } from './describe-story.ts';

const propsOf = (argTypes: unknown) => describeStory({ argTypes }).component.props;

/** What Storybook 10 sends for a story of a component with docgen. */
const button = {
  id: 'button--primary',
  parameters: {
    docs: { description: { component: ' The main action. ', story: 'As on the home screen.' } },
  },
  initialArgs: { type: 'primary', children: 'Continue', Icon: '_undefined_' },
  argTypes: {
    type: {
      name: 'type',
      description: 'Visual role.',
      control: { type: 'select', disable: false },
      options: ['primary', 'secondary'],
      type: { required: true, raw: "'primary' | 'secondary'", name: 'enum' },
      table: { type: { summary: 'union' }, defaultValue: { summary: "'primary'" } },
    },
    disabled: {
      name: 'disabled',
      description: '',
      control: { type: 'boolean', disable: true },
      type: { required: false, name: 'boolean' },
      table: { type: { summary: 'boolean' }, defaultValue: { summary: false } },
    },
  },
};

describe('describeStory', () => {
  it('reads the props, args and descriptions of a prepared story', () => {
    expect(describeStory(button)).toEqual({
      component: {
        description: 'The main action.',
        props: [
          {
            name: 'type',
            type: "'primary' | 'secondary'",
            required: true,
            description: 'Visual role.',
            defaultValue: "'primary'",
            control: 'select',
            options: ['"primary"', '"secondary"'],
          },
          {
            name: 'disabled',
            type: 'boolean',
            required: false,
            description: null,
            defaultValue: 'false',
            control: null,
          },
        ],
      },
      description: 'As on the home screen.',
      args: [
        { name: 'type', value: '"primary"' },
        { name: 'children', value: '"Continue"' },
      ],
    });
  });
});

describe('describeStory on a prop', () => {
  it('takes the type from wherever the story has it', () => {
    const types = {
      table: { table: { type: { summary: '() => void' } }, type: { raw: 'Function' } },
      kind: { table: { type: { summary: 'union' } } },
      name: { type: { name: 'object' } },
      short: { type: 'string', control: 'text' },
      none: {},
    };
    expect(propsOf(types).map(({ name, type, control }) => [name, type, control])).toEqual([
      ['table', '() => void', null],
      ['kind', 'union', null],
      ['name', 'object', null],
      ['short', 'string', 'text'],
      ['none', null, null],
    ]);
  });

  it('leaves out a prop that is hidden from the docs, and one without a name', () => {
    expect(propsOf({ secret: { table: { disable: true } }, '': {}, shown: {} })).toMatchObject([
      { name: 'shown' },
    ]);
  });

  it('follows the references telejson makes of what two props share', () => {
    const shared = '_duplicate_["args","0","argTypes","width","table"]';
    const [, height] = propsOf({
      width: { table: { type: { summary: 'number' }, defaultValue: { summary: '8' } } },
      height: { table: shared },
    });
    expect(height).toMatchObject({ type: 'number', defaultValue: '8' });
  });
});

describe('describeStory on odd input', () => {
  it.each([undefined, null, 'story', [], { argTypes: 'all', initialArgs: 3, parameters: [] }])(
    'says nothing about %j',
    (payload) => {
      expect(describeStory(payload)).toEqual({
        component: { description: null, props: [] },
        description: null,
        args: [],
      });
    },
  );

  it('keeps to the bounds of the contract', () => {
    const long = 'x'.repeat(5000);
    const many = <Value>(value: Value) =>
      Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`p${String(index)}`, value]));
    const options = Array.from({ length: 100 }, () => long);
    const argType = { description: long, control: long, options, type: { raw: long } };
    const { component, ...story } = describeStory({
      parameters: { docs: { description: { component: long, story: long } } },
      initialArgs: { [long]: long, ...many(long) },
      argTypes: { [long]: argType, ...many(argType) },
    });
    expect(component.props).toHaveLength(maxDocumentedProps);
    expect(component.props[0]?.name).toHaveLength(maxDisplayValueLength);
    expect(story.description).toHaveLength(maxDescriptionLength);
    const details = { title: 'P', sourcePath: null, play: 'none', ...story };
    const document = { version: 1, components: { P: component }, stories: { p: details } };
    expect(BuildStories.safeParse(document).error).toBeUndefined();
  });
});
