import { TargusError } from '@targus/core';

import type { ServiceDeps } from './deps.ts';

/** What a browser says about where a request comes from. */
export interface RequestOrigin {
  readonly method: string;
  /** The `Origin` header, if any. */
  readonly origin: string | undefined;
  /** The `Sec-Fetch-Site` header, if any. */
  readonly secFetchSite: string | undefined;
  /** The `Sec-Fetch-Dest` header, if any: what the browser wants the answer for. */
  readonly secFetchDest: string | undefined;
}

/** Methods that change nothing; every other method is a write. */
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

function refused(reason: string): TargusError {
  return new TargusError('forbidden', `cross-origin request refused: ${reason}`);
}

/**
 * A read may come from the review UI, or be a tab's own page, which is how a link on another site
 * opens. Nothing else of another page is ours. `SameSite=Lax` keeps the cookie off most of it, but
 * Safari sends it from the sandbox a published Storybook runs in (ADR 0052).
 */
function assertOwnRead({ secFetchSite, secFetchDest }: RequestOrigin): void {
  if (secFetchSite === undefined || ['same-origin', 'none'].includes(secFetchSite)) return;
  if (secFetchDest !== 'document') throw refused(`Sec-Fetch-Site is ${secFetchSite}`);
}

/**
 * A request with a session cookie must come from the review UI's own origin (ADR 0015), and a write
 * needs proof of it: `Sec-Fetch-Site`, when sent, must be `same-origin`, and `Origin`, when sent,
 * must be the origin of `PUBLIC_URL`; a write that carries neither header is refused, since every
 * current browser sends `Origin` on a POST. Project-token requests never reach this check.
 */
export function assertSameOrigin(deps: Pick<ServiceDeps, 'config'>, request: RequestOrigin): void {
  if (safeMethods.has(request.method.toUpperCase())) {
    assertOwnRead(request);
    return;
  }
  const { origin, secFetchSite } = request;
  if (origin === undefined && secFetchSite === undefined) {
    throw refused('the request has no Origin header');
  }
  if (secFetchSite !== undefined && secFetchSite !== 'same-origin') {
    throw refused(`Sec-Fetch-Site is ${secFetchSite}`);
  }
  if (origin !== undefined && origin !== new URL(deps.config.publicUrl).origin) {
    throw refused(`Origin ${origin} is not the review UI`);
  }
}
