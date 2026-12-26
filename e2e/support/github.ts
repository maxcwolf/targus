import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { e2eConfig } from '../config.ts';
import type { RecordedCheckRun, StubComment } from './github-stub.ts';

// Control helpers for the GitHub stub (support/github-stub.ts) a spec drives.

const stubUrl = `http://127.0.0.1:${e2eConfig.githubStubPort}`;

const CheckRuns = z.array(
  z.object({
    repo: z.string(),
    sha: z.string(),
    body: z.record(z.string(), z.unknown()),
  }),
);

const Comments = z.array(
  z.object({
    id: z.number(),
    repo: z.string(),
    prNumber: z.number(),
    body: z.string(),
    edits: z.number(),
  }),
);

/** Who the next "Sign in with GitHub" signs in as: `octocat` (an org member) or `outsider`. */
export async function signInNextAs(
  request: APIRequestContext,
  login: 'octocat' | 'outsider',
): Promise<void> {
  const response = await request.post(`${stubUrl}/__next-login`, { data: { login } });
  if (!response.ok()) throw new Error(`stub answered ${response.status()}`);
}

/** Every commit status the stub received for `repo`, oldest first. */
export async function checkRunsFor(
  request: APIRequestContext,
  repo: string,
): Promise<RecordedCheckRun[]> {
  const response = await request.get(`${stubUrl}/__check-runs`, { params: { repo } });
  return CheckRuns.parse(await response.json());
}

/** The comments on the pull requests of `repo`, as they now are. */
export async function commentsOn(request: APIRequestContext, repo: string): Promise<StubComment[]> {
  const response = await request.get(`${stubUrl}/__comments`, { params: { repo } });
  return Comments.parse(await response.json());
}
