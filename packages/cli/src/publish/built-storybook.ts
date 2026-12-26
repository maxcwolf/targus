import path from 'node:path';

import { TargusError } from '@targus/core';

import { exists, isStorybookUrl } from '../capture/storybook-dir.ts';

async function problemOf(dir: string): Promise<string | null> {
  if (isStorybookUrl(dir)) return 'is a URL';
  if (!(await exists(dir))) return 'does not exist';
  for (const file of ['index.json', 'iframe.html']) {
    if (!(await exists(path.join(dir, file)))) return `has no ${file}`;
  }
  return null;
}

/**
 * Check that `dir`, which came from `setting` (a flag or a config key), is what `storybook build`
 * wrote. Only that can be published, never the URL of a running Storybook.
 */
export async function checkBuiltStorybook(dir: string, setting: string): Promise<void> {
  const problem = await problemOf(dir);
  if (problem === null) return;
  throw new TargusError(
    'bad_request',
    `${setting} ${dir} ${problem}: publishing needs the directory \`storybook build\` wrote`,
  );
}
