import type { Build } from '@targus/core/browser';

const second = 1000;
const hour = 60 * 60 * second;

/**
 * How long to wait before reading builds again: until the results of one that is still uploading
 * arrive, else never. A run that has gone on for an hour has probably died, so it is asked about less
 * often; the server marks it as failed in the end. `readAt` is when the builds were last read.
 */
export function uploadPollInterval(
  builds: readonly Pick<Build, 'status' | 'createdAt'>[],
  readAt: number,
): number | false {
  const uploading = builds.filter((build) => build.status === 'in_progress');
  if (uploading.length === 0) return false;
  const newest = Math.max(...uploading.map((build) => Date.parse(build.createdAt)));
  return readAt - newest < hour ? 5 * second : 60 * second;
}
