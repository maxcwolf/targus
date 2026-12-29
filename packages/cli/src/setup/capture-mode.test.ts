import { describe, expect, it } from 'vitest';

import { chromaticEntry } from './app-dir.fake.ts';
import { addCaptureMode, channelOptions } from './capture-mode.ts';

const importLine = "import { isTargus } from '@targus/react-native';\n";

describe('addCaptureMode', () => {
  it("adds the three options to what Storybook's own template writes", () => {
    const text = `import { view } from './storybook.requires';

const StorybookUIRoot = view.getStorybookUI({
  storage: {
    getItem: AsyncStorage.getItem,
    setItem: AsyncStorage.setItem,
  },
});
`;
    const edited = addCaptureMode(text);

    expect(edited).toBe(`import { view } from './storybook.requires';
${importLine}
const StorybookUIRoot = view.getStorybookUI({
  storage: {
    getItem: AsyncStorage.getItem,
    setItem: AsyncStorage.setItem,
  },
  onDeviceUI: !isTargus(),
  enableWebsockets: isTargus(),
  shouldPersistSelection: !isTargus(),
});
`);
    expect(addCaptureMode(edited ?? '')).toBe(edited);
  });

  it('gives a call without options its options', () => {
    expect(addCaptureMode('const UI = view.getStorybookUI();\n')).toBe(
      `${importLine}const UI = view.getStorybookUI({\n  onDeviceUI: !isTargus(),\n  enableWebsockets: isTargus(),\n  shouldPersistSelection: !isTargus(),\n});\n`,
    );
  });
});

describe('addCaptureMode and options that are there', () => {
  it('turns options fixed the wrong way round, and keeps those that suit a capture', () => {
    const text = 'view.getStorybookUI({ ...rest, onDeviceUI: true, enableWebsockets: true })';

    expect(addCaptureMode(text)).toBe(
      `${importLine}view.getStorybookUI({ ...rest, onDeviceUI: !isTargus(), enableWebsockets: true,\n  shouldPersistSelection: !isTargus(),\n})`,
    );
  });

  it('leaves a switch of the app as it is, and uses it for what is missing', () => {
    const full = `const isTargus = process.env.EXPO_PUBLIC_TARGUS === 'true';
view.getStorybookUI({
  onDeviceUI: !isTargus,
  enableWebsockets: isTargus,
  shouldPersistSelection: !isTargus, // keep
});
`;
    expect(addCaptureMode(full)).toBe(full);
    expect(addCaptureMode(full.replace('  onDeviceUI: !isTargus,\n', ''))).toContain(
      'shouldPersistSelection: !isTargus, // keep\n  onDeviceUI: !isTargus,\n});',
    );
  });

  it('does not take an option of a nested object for its own', () => {
    expect(addCaptureMode('view.getStorybookUI({ theme: { onDeviceUI: false } })')).toContain(
      'onDeviceUI: !isTargus(),',
    );
  });

  it.each([
    ['options from elsewhere', 'view.getStorybookUI(options);'],
    ['no call', 'export const a = 1;'],
    ['two calls', 'view.getStorybookUI({}); view.getStorybookUI({});'],
    ['a call that never closes', 'view.getStorybookUI({'],
  ])('does not touch %s', (_, text) => {
    expect(addCaptureMode(text)).toBeNull();
  });
});

describe('addCaptureMode and options written another way', () => {
  it('changes an option whose name is in quotes, instead of adding it again', () => {
    const edited = addCaptureMode(`getStorybookUI({ 'onDeviceUI': true, "port": 7100 });\n`);

    expect(edited?.match(/onDeviceUI/g)).toHaveLength(1);
    expect(edited).toContain("'onDeviceUI': !isTargus()");
    expect(channelOptions(`getStorybookUI({ "port": 7100 })`)?.port).toBe(7100);
  });

  it('leaves the file alone when what is spread in later could replace an option', () => {
    expect(addCaptureMode('getStorybookUI({ onDeviceUI: true, ...common });\n')).toBeNull();
    expect(addCaptureMode('getStorybookUI({ ...common, onDeviceUI: true });\n')).toContain(
      '...common, onDeviceUI: !isTargus()',
    );
  });
});

describe('addCaptureMode and what is false in a release build', () => {
  it('replaces __DEV__ where it is the wrong way round, and only there', () => {
    const text = 'view.getStorybookUI({ enableWebsockets: __DEV__, onDeviceUI: __DEV__ });';

    expect(addCaptureMode(text)).toContain('enableWebsockets: isTargus(), onDeviceUI: __DEV__,');
    expect(addCaptureMode(text.replace(/__DEV__/g, '!__DEV__'))).toContain(
      'enableWebsockets: !__DEV__, onDeviceUI: !isTargus(),',
    );
  });
});

describe('addCaptureMode and another isTargus', () => {
  it.each([
    ['of another file', "import { isTargus } from './env';\n"],
    ['by default', "import isTargus from './env';\n"],
    ['of its own, as a function', 'function isTargus() { return true; }\n'],
    ['of its own, as an arrow function', 'const isTargus = () => env.TARGUS;\n'],
    ['taken from an object', 'const { isTargus } = env;\n'],
  ])('does not touch a file with one %s', (_, declared) => {
    expect(addCaptureMode(`${declared}view.getStorybookUI({});\n`)).toBeNull();
  });

  it('uses the one of the package that is there', () => {
    const edited = addCaptureMode(`${importLine}view.getStorybookUI({});\n`);

    expect(edited?.match(/import/g)).toHaveLength(1);
    expect(edited).toContain('enableWebsockets: isTargus(),');
  });
});

describe('channelOptions', () => {
  it('reads a port and a host that are not the usual ones', () => {
    expect(channelOptions("getStorybookUI({ port: 7100, host: '192.168.1.4' })")).toEqual({
      port: 7100,
      host: "'192.168.1.4'",
      ownSwitch: null,
      isIosOnly: false,
    });
    expect(channelOptions("getStorybookUI({ host: 'localhost' })")).toMatchObject({ host: null });
    expect(channelOptions('getStorybookUI()')).toEqual({
      ...{ port: null, host: null, ownSwitch: null, isIosOnly: false },
    });
    expect(channelOptions('export default 1;')).toBeNull();
  });

  it('names the variable that turns the channel on, itself or through a constant', () => {
    const own = (text: string) => channelOptions(text)?.ownSwitch;

    expect(own("getStorybookUI({ enableWebsockets: process.env.WS === '1' })")?.variable).toBe(
      'WS',
    );
    expect(
      own("const on = process.env.WS === '1';\ngetStorybookUI({ enableWebsockets: on })")?.variable,
    ).toBe('WS');
    expect(own('getStorybookUI({ enableWebsockets })')).toEqual({
      variable: null,
      source: 'enableWebsockets',
    });
    expect(own('getStorybookUI({ enableWebsockets: isTargus() })')).toBeNull();
    expect(own('const on = __DEV__;\ngetStorybookUI({ enableWebsockets: on })')).not.toBeNull();
  });

  it('tells a channel that only iOS opens from one with a variable for Android too', () => {
    const constant = (value: string) =>
      channelOptions(
        `const isCapture =\n  ${value};\ngetStorybookUI({ enableWebsockets: isCapture })`,
      );

    expect(channelOptions('getStorybookUI({ enableWebsockets: isTargus() })')?.isIosOnly).toBe(
      true,
    );
    expect(constant('isTargus()')).toMatchObject({ ownSwitch: null, isIosOnly: true });
    expect(constant("isTargus() || process.env.EXPO_PUBLIC_TARGUS === 'true'")).toMatchObject({
      ...{ ownSwitch: null, isIosOnly: false },
    });
  });
});

describe('channelOptions and a constant that no semicolon ends', () => {
  it.each([
    ['isTargus()', true],
    ['(isTargus())', true],
    ['!!isTargus()', true],
    ["isTargus() || process.env.EXPO_PUBLIC_TARGUS === 'true'", false],
    ["isTargus() ||\n  process.env.EXPO_PUBLIC_TARGUS === 'true'", false],
    ["isTargus()\n  || process.env.EXPO_PUBLIC_TARGUS === 'true'", false],
  ])('reads %s', (value, isIosOnly) => {
    const text = `const isCapture = ${value}\nconst UI = getStorybookUI({ enableWebsockets: isCapture })\n`;

    expect(channelOptions(text)).toMatchObject({ ownSwitch: null, isIosOnly });
  });
});

describe('an entry file that is set up for Chromatic', () => {
  it('hides the Storybook UI under targus too, and leaves the rest to its variables', () => {
    const edited = addCaptureMode(chromaticEntry) ?? '';

    expect(edited).toBe(
      chromaticEntry
        .replace("requires';\n", `requires';\n${importLine}`)
        .replace('onDeviceUI: process', 'onDeviceUI: !isTargus() && process')
        .replace("'true',\n});", "'true',\n  shouldPersistSelection: !isTargus(),\n});"),
    );
    expect(addCaptureMode(edited)).toBe(edited);
  });

  it('puts a choice of the app in brackets, and finds a variable behind a constant', () => {
    expect(addCaptureMode('getStorybookUI({ onDeviceUI: process.env.UI ?? true });')).toContain(
      'onDeviceUI: !isTargus() && (process.env.UI ?? true),',
    );
    expect(
      addCaptureMode("const ui = process.env.UI !== 'no';\ngetStorybookUI({ onDeviceUI: ui });"),
    ).toContain('onDeviceUI: !isTargus() && ui,');
  });

  it('connects to this Mac, since nothing sets the address outside of Chromatic', () => {
    expect(channelOptions(chromaticEntry)).toMatchObject({ host: null, port: null });
    expect(channelOptions("getStorybookUI({ host: process.env.HOST ?? '10.0.0.2' })")?.host).toBe(
      "process.env.HOST ?? '10.0.0.2'",
    );
  });

  it('leaves a capture mode of the app alone, whose one variable turns on the channel too', () => {
    const own = `const isCapture = process.env.CAPTURE === '1';
getStorybookUI({ onDeviceUI: !isCapture, enableWebsockets: isCapture, shouldPersistSelection: false });
`;
    expect(addCaptureMode(own)).toBe(own);
  });
});
