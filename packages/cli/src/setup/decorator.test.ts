import { describe, expect, it } from 'vitest';

import { addDecorator, hasDecorator } from './decorator.ts';

const importLine = "import { withTargus } from '@targus/react-native';\n";

/** The edited file without its import, which `addImport` has tests for. */
const decorated = (text: string): string | undefined => addDecorator(text)?.replace(importLine, '');

describe('addDecorator', () => {
  it('goes last in a list on one line', () => {
    expect(decorated('const preview = {\n  decorators: [withTheme],\n};\n')).toBe(
      'const preview = {\n  decorators: [withTheme, withTargus],\n};\n',
    );
  });

  it('goes last in a list over several lines, after a comment and a function', () => {
    const text = `const preview: Preview = {
  decorators: [
    withTheme, // ] the theme
    (Story) => (
      <View style={{ flex: 1 }}>
        <Story />
      </View>
    ) // last
  ],
};
`;
    expect(decorated(text)).toBe(text.replace(') // last\n', '), // last\n    withTargus,\n'));
  });

  it('keeps a trailing comma as the only one', () => {
    expect(decorated('export default {\n  decorators: [\n    withTheme,\n  ],\n};\n')).toBe(
      'export default {\n  decorators: [\n    withTheme,\n    withTargus,\n  ],\n};\n',
    );
  });

  it('fills an empty list, and one that is an export of its own', () => {
    expect(decorated('export default { decorators: [] };\n')).toBe(
      'export default { decorators: [withTargus] };\n',
    );
    expect(decorated('export const decorators: Decorator[] = [withTheme];\n')).toBe(
      'export const decorators: Decorator[] = [withTheme, withTargus];\n',
    );
  });
});

describe('addDecorator to other files', () => {
  it('adds the list to a preview without one', () => {
    expect(decorated('const preview: Preview = {\n  parameters: {},\n};\n')).toBe(
      'const preview: Preview = {\n  decorators: [withTargus],\n  parameters: {},\n};\n',
    );
    expect(decorated('export default {};\n')).toBe(
      'export default {\n  decorators: [withTargus],\n};\n',
    );
  });

  it('leaves a file that has it as it is, but not one that only mentions it', () => {
    const text = `${importLine}export default { decorators: [withTargus] };\n`;

    expect(addDecorator(text)).toBe(text);
    expect(addDecorator('// withTargus\nexport default {};\n')).toContain('[withTargus]');
  });

  it.each([
    ['a list built elsewhere', 'export default { decorators: shared };\n'],
    ['two lists', 'const a = { decorators: [] };\nconst b = { decorators: [] };\n'],
    ['no preview object', 'export default makePreview();\n'],
    ['a list that never closes', 'export default { decorators: [withTheme\n'],
  ])('does not touch %s', (_, text) => {
    expect(addDecorator(text)).toBeNull();
  });
});

describe('a preview that spreads another one', () => {
  it('is left alone when what is spread in could replace the list', () => {
    expect(addDecorator('const preview = { ...base, parameters: {} };\n')).toBeNull();
    expect(addDecorator('const preview = { decorators: [withTheme], ...base };\n')).toBeNull();
  });

  it('gets the decorator in a list after the spread, or beside a spread further in', () => {
    expect(decorated('const preview = { ...base, decorators: [withTheme] };\n')).toBe(
      'const preview = { ...base, decorators: [withTheme, withTargus] };\n',
    );
    expect(decorated('const preview = { parameters: { ...shared } };\n')).toContain(
      'decorators: [withTargus],\n parameters',
    );
  });

  it('does not count as having it while the list is before the spread', () => {
    const lost = `${importLine}const preview = { decorators: [withTargus], ...base };\n`;

    expect(hasDecorator(lost)).toBe(false);
    expect(addDecorator(lost)).toBeNull();
    expect(
      hasDecorator(`${importLine}const preview = { ...base, decorators: [withTargus] };`),
    ).toBe(true);
  });
});

describe('a preview that init could misread', () => {
  it('does not take the import alone for the use of it', () => {
    expect(hasDecorator(`${importLine}const preview = {};\n`)).toBe(false);
    expect(addDecorator(`${importLine}const preview = {};\n`)).toContain('[withTargus]');
  });

  it('has it under another name too', () => {
    const text = `import { withTargus as last } from '@targus/react-native';
export default { decorators: [last] };
`;
    expect(hasDecorator(text)).toBe(true);
    expect(addDecorator(text)).toBe(text);
  });

  it('is left alone when the only list belongs to something else', () => {
    const text = 'const preview = { parameters: { docs: { decorators: [withTheme] } } };\n';

    expect(addDecorator(text)).toBeNull();
  });

  it('is left alone when a regular expression has a bracket', () => {
    const text = `const preview = {
  decorators: [(S) => { const m = /[)]/.test(x); return <S/>; }],
};
`;
    expect(addDecorator(text)).toBeNull();
  });
});
