import {
  platformLabel,
  type Build,
  type BuildSibling,
  type BuildStatus,
  type GetBuildResponse,
} from '@targus/core/browser';

const outcomes: Record<BuildStatus, string> = {
  pending: '',
  accepted: 'approved',
  denied: 'denied',
  passed: 'passed',
  failed: 'failed',
  in_progress: 'in progress',
};

/** `3 to review`, `passed`, or both: a story that fails does not take the changes away. */
function stateOf({ status, pendingCount }: BuildSibling): string {
  const waiting = pendingCount > 0 ? `${String(pendingCount)} to review` : '';
  return [outcomes[status], waiting].filter(Boolean).join(', ');
}

type Captured = Pick<Build, 'platform' | 'target' | 'device'>;

/** The device, as people know it. The web has a browser and its version instead, which nobody does. */
const deviceOf = ({ platform, device }: Captured): string =>
  platform === 'web' ? platformLabel(platform) : device;

/** The device, with its target when another build of the commit has the same one: `iPhone 16 dark`. */
function nameOf(build: Captured, all: readonly Captured[]): string {
  const device = deviceOf(build);
  const isShared = all.filter((other) => deviceOf(other) === device).length > 1;
  return isShared && build.target !== '' ? `${device} ${build.target}` : device;
}

/** Another build of the commit, in words. */
export interface OtherBuild {
  readonly sibling: BuildSibling;
  readonly name: string;
  readonly state: string;
}

/** What the commit of a build has on other platforms and devices. */
export function otherBuilds({ build, siblings = [] }: GetBuildResponse): OtherBuild[] {
  const all = [build, ...siblings];
  return siblings.map((sibling) => ({
    sibling,
    name: nameOf(sibling, all),
    state: stateOf(sibling),
  }));
}

/** The build to review after this one: the first of the commit with changes that wait for it. */
export const nextToReview = (item: GetBuildResponse): OtherBuild | undefined =>
  otherBuilds(item).find(({ sibling }) => sibling.pendingCount > 0);
