import { TargusError } from '@targus/core';

import { failureReason } from '../logging/request-log.ts';
import type { ServiceDeps } from './deps.ts';

/** GitHub's own refusal: the installation is suspended, or lacks a permission it was asked for. */
function isRefusal(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'status' in error && error.status === 403;
}

/**
 * What `ask` answers. When GitHub does not answer, `forbidden` with what to do about it instead of
 * a bare 500, and the reason on the request's log line. The message does not name the account: the
 * reviewer may not belong to it.
 */
export async function answerFromGitHub<T>(
  deps: Pick<ServiceDeps, 'log'>,
  installationId: number,
  ask: () => Promise<T>,
): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    deps.log.warn('installation_unchecked', { installationId, reason: failureReason(error) });
    throw new TargusError(
      'forbidden',
      isRefusal(error)
        ? 'GitHub refused to answer: the targus App may be suspended or lack a permission; check its settings on GitHub'
        : 'your access cannot be checked right now, because GitHub did not answer; try again in a minute',
    );
  }
}
