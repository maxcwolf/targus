import { stat } from 'node:fs/promises';
import path from 'node:path';

import { TargusError } from '@targus/core';

/** Whether `--storybook` names a running Storybook rather than a directory. */
export function isStorybookUrl(storybook: string): boolean {
  return /^https?:\/\//i.test(storybook);
}

/** Whether there is a file or a directory at `file`. */
export const exists = (file: string): Promise<boolean> =>
  stat(file).then(
    () => true,
    () => false,
  );

/** Check a `--storybook` directory before anything slow: it exists and holds a built Storybook. */
export async function checkStorybook(storybook: string): Promise<void> {
  if (isStorybookUrl(storybook)) return;
  if (await exists(path.resolve(storybook, 'index.json'))) return;
  const problem = (await exists(path.resolve(storybook))) ? 'has no index.json' : 'does not exist';
  throw new TargusError(
    'bad_request',
    `--storybook ${storybook} ${problem}: pass the directory \`storybook build\` wrote, or the ` +
      'http:// or https:// URL of a running Storybook',
  );
}
