import { StorybookIndex, TargusError, type StoryIndexEntry } from '@targus/core';

import { summarizeIssues } from '../errors/zod-summary.ts';

/**
 * The stories of an `index.json` body, in the order Storybook lists them. Docs entries are not
 * stories and are left out.
 */
export function parseStorybookIndex(body: unknown, source: string): readonly StoryIndexEntry[] {
  const parsed = StorybookIndex.safeParse(body);
  if (!parsed.success) {
    throw new TargusError(
      'bad_request',
      `${source} is not a Storybook 7+ index.json:\n${summarizeIssues(parsed.error.issues)}`,
    );
  }
  return Object.values(parsed.data.entries)
    .filter((entry) => entry.type === undefined || entry.type === 'story')
    .map(({ id, title, name, importPath }) => ({ id, title, name, importPath }));
}
