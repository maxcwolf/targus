import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Test-only: a small built Storybook, plus `extra` files by path, somewhere under `parent`. */
export async function writeBuiltStorybook(
  parent: string,
  extra: Readonly<Record<string, string>> = {},
): Promise<string> {
  const dir = path.join(await mkdtemp(path.join(parent, 'built-')), 'storybook-static');
  const files = {
    'index.json': '{"v":5,"entries":{}}',
    'iframe.html': '<p>preview</p>',
    'assets/iframe-1.js': 'export {}',
    ...extra,
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), text);
  }
  return dir;
}
