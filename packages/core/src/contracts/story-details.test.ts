import { describe, expect, it } from 'vitest';

import { BuildStories, maxDisplayValueLength, maxDocumentedProps } from './story-details.ts';

const prop = {
  name: 'size',
  type: "'small' | 'large'",
  required: true,
  description: null,
  defaultValue: "'small'",
  control: 'select',
  options: ['small', 'large'],
};
const story = {
  title: 'Button',
  sourcePath: 'src/Button.stories.tsx',
  description: 'The main action',
  args: [{ name: 'size', value: "'large'" }],
  play: 'passed',
};
const document = {
  version: 1,
  components: { Button: { description: null, props: [prop] } },
  stories: { 'button--primary': story },
};
const accepts = (overrides: object) =>
  BuildStories.safeParse({ ...document, ...overrides }).success;

describe('BuildStories', () => {
  it('reads a document, with no thumbnails when it names none', () => {
    expect(BuildStories.parse(document)).toEqual({ ...document, thumbnails: {} });
  });

  it('takes a prop that does not say whether it is required for an optional one', () => {
    const rest = { ...prop, required: undefined };
    const parsed = BuildStories.parse({
      ...document,
      components: { Button: { description: null, props: [rest] } },
    });
    expect(parsed.components.Button?.props[0]?.required).toBe(false);
  });

  it('refuses another version, so an old reader never misreads a new document', () => {
    expect(accepts({ version: 2 })).toBe(false);
  });

  it('maps image hashes to image hashes only', () => {
    const [full, small] = ['a'.repeat(64), 'b'.repeat(64)];
    expect(accepts({ thumbnails: { [full]: small } })).toBe(true);
    expect(accepts({ thumbnails: { [full]: 'https://example.com/x.png' } })).toBe(false);
    expect(accepts({ thumbnails: { button: small } })).toBe(false);
  });

  it('bounds the values and how many there are', () => {
    const long = 'x'.repeat(maxDisplayValueLength + 1);
    const many = Array.from({ length: maxDocumentedProps + 1 }, () => prop);
    expect(accepts({ components: { Button: { description: null, props: many } } })).toBe(false);
    const args = [{ name: 'label', value: long }];
    expect(accepts({ stories: { 'button--primary': { ...story, args } } })).toBe(false);
  });
});
