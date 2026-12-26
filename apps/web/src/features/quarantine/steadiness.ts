import { flakyBranches, type StoryFlakiness } from '@targus/core/browser';

import { plural } from '../../components/format.ts';

const times = (count: number): string => (count === 1 ? 'once' : `${String(count)} times`);

/** "a", "a and b", "a, b and c". */
const inWords = (parts: readonly string[]): string =>
  [parts.slice(0, -1).join(', '), parts.at(-1)].filter(Boolean).join(' and ');

/** "In its last 20 captures it was unstable 3 times and went back to an earlier look once." */
export function flakySigns(flakiness: StoryFlakiness): string {
  const { captures, unstable, returned, scattered } = flakiness;
  const signs = [
    unstable > 0 ? `was unstable ${times(unstable)}` : '',
    returned > 0 ? `went back to an earlier look ${times(returned)}` : '',
    scattered >= flakyBranches
      ? `changed on ${String(scattered)} branches and pull requests, on each in another way`
      : '',
  ].filter((sign) => sign !== '');
  return `In its last ${plural(captures, 'capture')} it ${inWords(signs)}.`;
}

/** How a quarantined story did lately, for who thinks of releasing it. Null when nothing is known. */
export function steadiness({ captures, differed, steady }: StoryFlakiness): string | null {
  if (captures === 0) return null;
  const last = captures === 1 ? 'last capture' : `last ${String(captures)} captures`;
  if (differed === 0) return `It has not differed from its baseline in its ${last}.`;
  const newest = steady === 1 ? 'the newest' : `the newest ${String(steady)}`;
  const since = steady === 0 ? 'the newest included' : `but not in ${newest}`;
  return `It differed in ${String(differed)} of its ${last}, ${since}.`;
}
