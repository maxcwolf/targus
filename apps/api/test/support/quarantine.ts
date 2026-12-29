import type { ServiceDeps } from '../../src/services/deps.ts';
import { imageHash } from './fixtures.ts';
import type { reviewedProject } from './reviews.ts';

// What the tests of quarantined stories share.

type Setup = Awaited<ReturnType<typeof reviewedProject>>;

/** The status and the number of quarantined stories of a build as it is stored. */
export async function countedAs(
  { deps }: { readonly deps: Pick<ServiceDeps, 'builds'> },
  id: string,
) {
  const build = await deps.builds.findAnyById(id);
  return [build?.status, build?.tally.counts.quarantined];
}

/** What GitHub was last told of the build. */
export const lastCheck = ({ github }: Setup, id: string): string | undefined =>
  github.updates.findLast(({ detailsUrl }) => detailsUrl.endsWith(`/${id}`))?.state.summary;

/** A build of the default branch. */
export const onMain = { branch: 'main', prNumber: null };

/** What a reviewer asks for who quarantines one variant. */
export const because = (reason: string) => ({ reason, allVariants: false });

/** Story `a`, looking as its baseline does. */
export const unchanged = {
  storyId: 'a',
  state: 'unchanged',
  baselineHash: imageHash('1'),
  imageHash: imageHash('1'),
} as const;
