import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import type { FeatureName, MeResponse, ReviewerUser } from '@targus/core/browser';
import { createContext, useContext } from 'react';

import { getMe, isSignedOut, queryKeys } from '../../api-client/index.ts';

/** The signed-in reviewer; the query errors with a `SignedOutError` when signed out. */
export function useMe(): UseQueryResult<MeResponse> {
  return useQuery({ queryKey: queryKeys.me, queryFn: getMe, staleTime: 5 * 60 * 1000 });
}

/**
 * Whether the server has `feature` on (ADR 0048); false until the reviewer has loaded. It reads
 * what `useMe` fetched and never fetches itself, so it is safe anywhere below the auth gate.
 */
export function useFeature(feature: FeatureName): boolean {
  return useLoadedMe()?.features[feature] ?? false;
}

/** The login of the signed-in reviewer, as `useFeature` knows them; undefined until they have loaded. */
export function useLogin(): string | undefined {
  return useLoadedMe()?.user.login;
}

function useLoadedMe(): MeResponse | undefined {
  return useQuery({ queryKey: queryKeys.me, queryFn: getMe, enabled: false }).data;
}

/** The signed-in reviewer, as `useFeature` reads the flags: it never fetches. */
export function useReviewer(): ReviewerUser | undefined {
  return useQuery({ queryKey: queryKeys.me, queryFn: getMe, enabled: false }).data?.user;
}

/**
 * True when the session ended mid-visit: `me` had loaded the reviewer, then a refetch (started
 * by any 401, see app/query-client.ts) answered signed out. A first visit without a session is
 * not "expired"; `me` has no data then.
 */
export function isSessionExpired(me: UseQueryResult<MeResponse>): boolean {
  return me.data !== undefined && me.isError && isSignedOut(me.error);
}

/**
 * The auth gate's `isSessionExpired`, for the pages below it. A context rather than another
 * `useMe()`: a new observer of a failed `me` query refetches it on mount, which would loop.
 */
export const SessionExpiredContext = createContext(false);

export function useSessionExpired(): boolean {
  return useContext(SessionExpiredContext);
}

/** The query parameter a sign-in that came to nothing leaves on the page it returns to. */
const problemParam = 'signin';

const problems = {
  cancelled: 'The sign-in was cancelled on GitHub.',
  expired: 'The sign-in took too long, or was started in another browser. Try again.',
  failed: 'GitHub did not complete the sign-in. Try again in a moment.',
};

/** What went wrong with the sign-in that just came back to this page, or null. */
export function useSignInProblem(): string | null {
  const problem = useRouterState({
    select: ({ location }) => new URLSearchParams(location.searchStr).get(problemParam),
  });
  return problem !== null && Object.hasOwn(problems, problem)
    ? problems[problem as keyof typeof problems]
    : null;
}

/** `href` without the last sign-in's problem, which the next one must not come back to. */
function withoutProblem(href: string): string {
  const url = new URL(href, globalThis.location.origin);
  if (!url.searchParams.has(problemParam)) return href;
  url.searchParams.delete(problemParam);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The current page as a same-origin path with query and hash, for the login's `returnTo`. */
export function useReturnTo(): string {
  return useRouterState({ select: (state) => withoutProblem(state.location.href) });
}
