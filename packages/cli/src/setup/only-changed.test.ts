import { describe, expect, it } from 'vitest';

import { addMetroList, addWebList } from './only-changed.ts';

const line = "const { withTargusMetro } = require('@targus/react-native/metro');\n";

describe('addMetroList', () => {
  it('wraps what is exported, over several lines, and requires the wrapper', () => {
    const text = `const { withStorybook } = require('@storybook/react-native/metro/withStorybook');

const config = getDefaultConfig(__dirname);

module.exports = withStorybook(config, {
  configPath: './.rnstorybook', // here
});
`;
    const edited = addMetroList(text);

    expect(edited).toBe(
      text
        .replace("withStorybook');\n", `withStorybook');\n${line}`)
        .replace('exports = with', 'exports = withTargusMetro(with')
        .replace('});\n', '}));\n'),
    );
    expect(addMetroList(edited ?? '')).toBe(edited);
  });

  it('manages without a semicolon and without another require', () => {
    expect(addMetroList('module.exports = config\n')).toBe(
      `${line}module.exports = withTargusMetro(config)\n`,
    );
  });

  it.each([
    ['another kind of module', 'export default config;\n'],
    ['two exports', 'module.exports = a;\nmodule.exports = b;\n'],
    ['an export that code follows without a semicolon', 'module.exports = a\nconsole.log(1)\n'],
    ['a bracket that does not close', 'module.exports = f(a;\n'],
    ['nothing', 'module.exports = ;\n'],
  ])('does not touch %s', (_, text) => {
    expect(addMetroList(text)).toBeNull();
  });
});

describe('addWebList', () => {
  it('goes last in the list of addons, once', () => {
    const edited = addWebList("export default { addons: ['@storybook/addon-docs'] };\n");

    expect(edited).toBe("export default { addons: ['@storybook/addon-docs', '@targus/cli'] };\n");
    expect(addWebList(edited ?? '')).toBe(edited);
    const fromCheckout = "addons: ['../../targus/packages/cli/dist/storybook/preset.js']";
    expect(addWebList(fromCheckout)).toBe(fromCheckout);
  });

  it('does not touch a file without one list', () => {
    expect(addWebList('export default {};\n')).toBeNull();
    expect(addWebList('export default { addons: [ };\n')).toBeNull();
  });
});
