import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { ExecError, type Exec } from '../adapters/exec.adapter.ts';

/** Test-only: write `files` (their paths and texts) into a new temp directory, and return it. */
export async function writeAppDir(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'targus-app-')));
  await addFiles(root, files);
  return root;
}

export async function addFiles(
  root: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  }
}

export const packageJson = (content: object): string => JSON.stringify(content);

/** Test-only: what `npx create-expo-app` and Storybook's own init leave behind, more or less. */
export const expoAppFiles: Readonly<Record<string, string>> = {
  'package.json': packageJson({
    main: 'index.ts',
    dependencies: { expo: '~57.0.0', 'react-native': '0.86.3' },
    devDependencies: { '@storybook/react-native': '^10.7.1' },
  }),
  'node_modules/@storybook/react-native/package.json': packageJson({ version: '10.7.1' }),
  'node_modules/@targus/react-native/package.json': packageJson({ version: '1.2.3' }),
  'node_modules/@targus/cli/package.json': packageJson({ version: '1.2.3' }),
  'package-lock.json': '{}',
  'metro.config.js': `const { withStorybook } = require('@storybook/react-native/metro/withStorybook');
module.exports = withStorybook(config);
`,
  'App.tsx': "if (process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true') {}\n",
  '.rnstorybook/main.ts': "import type { StorybookConfig } from '@storybook/react-native';\n",
  '.rnstorybook/preview.tsx': 'const preview = {\n  decorators: [withTheme],\n};\n',
  '.rnstorybook/index.tsx': 'const UI = view.getStorybookUI({\n  storage,\n});\n',
};

/** Test-only: the files but one. */
export const without = (
  files: Readonly<Record<string, string>>,
  name: string,
): Record<string, string> =>
  Object.fromEntries(Object.entries(files).filter(([file]) => file !== name));

export interface FakeExec {
  readonly exec: Exec;
  readonly calls: string[];
}

/**
 * Test-only: an `Exec` that answers a command with the first entry whose key it contains: a text
 * for stdout, or an Error to fail with. Any other command fails as a program would.
 */
export function createFakeExec(answers: Readonly<Record<string, string | Error>>): FakeExec {
  const calls: string[] = [];
  const exec: Exec = (file, args) => {
    const command = [file, ...args].join(' ');
    calls.push(command);
    const answer = Object.entries(answers).find(([part]) => command.includes(part))?.[1];
    if (typeof answer === 'string') {
      return Promise.resolve({ stdout: Buffer.from(answer), stderr: '' });
    }
    return Promise.reject(answer ?? new ExecError(`${command} failed: no answer`, 'no answer'));
  };
  return { exec, calls };
}

/** Test-only: the entry file that Chromatic's guide for React Native has a team write. */
export const chromaticEntry = [
  "import { view } from './storybook.requires';",
  '',
  'const StorybookUIRoot = view.getStorybookUI({',
  "  enableWebsockets: process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true',",
  "  host: process.env.EXPO_PUBLIC_STORYBOOK_WEBSOCKET_HOST || 'localhost',",
  "  port: parseInt(process.env.EXPO_PUBLIC_STORYBOOK_WEBSOCKET_PORT || '7007', 10),",
  "  secured: process.env.EXPO_PUBLIC_STORYBOOK_WEBSOCKET_SECURED === 'true',",
  "  onDeviceUI: process.env.EXPO_PUBLIC_STORYBOOK_DISABLE_UI !== 'true',",
  '});',
  '',
  'export default StorybookUIRoot;',
  '',
].join('\n');
