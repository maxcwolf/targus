import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { e2eConfig } from '../config.ts';

// Just the response fields the e2e suite asserts on. The full contracts live in @targus/core and
// are tested in apps/api; here a field that went missing or changed type fails the parse.

const CreatedProject = z.object({ token: z.string().min(32) });

const BuildBody = z.object({
  build: z.object({
    id: z.string(),
    sha: z.string(),
    branch: z.string(),
    prNumber: z.number().nullable(),
    trigger: z.enum(['pr', 'main']),
    status: z.string(),
    baselineBuildId: z.string().nullable(),
    firstBuild: z.boolean(),
    checkRunId: z.number().nullable(),
    platform: z.enum(['ios', 'android', 'web']),
    pixelRatio: z.number().nullable(),
    appearance: z.string().nullable(),
  }),
  summary: z.object({
    status: z.string(),
    conclusion: z.string().nullable(),
    pendingCount: z.number(),
  }),
});
export type BuildBody = z.infer<typeof BuildBody>;

const BuildStoriesBody = z.object({
  components: z.record(
    z.string(),
    z.object({ props: z.array(z.object({ name: z.string(), required: z.boolean() })) }),
  ),
  stories: z.record(
    z.string(),
    z.object({
      description: z.string().nullable(),
      args: z.array(z.object({ name: z.string(), value: z.string() })),
      play: z.string(),
    }),
  ),
});

const SnapshotsBody = z.object({
  snapshots: z.array(
    z.object({
      id: z.string(),
      storyId: z.string(),
      variant: z.string(),
      state: z.string(),
      imageHash: z.string().nullable(),
      width: z.number().nullable(),
      height: z.number().nullable(),
    }),
  ),
});
export type SnapshotsBody = z.infer<typeof SnapshotsBody>;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function json(response: Awaited<ReturnType<APIRequestContext['get']>>): Promise<unknown> {
  if (!response.ok()) {
    throw new Error(`${response.url()} answered ${response.status()}: ${await response.text()}`);
  }
  return response.json();
}

/**
 * Create a project through the admin route and return its token (shown once). The GitHub org is
 * the repo's owner; orgs are shared between projects, so specs that need different installation
 * settings use different owners. With an installation id the Worker reports check runs to the
 * GitHub stub and checks org membership there; without one it skips both.
 */
export async function createProject(
  request: APIRequestContext,
  repo: string,
  installationId: number | null = null,
): Promise<string> {
  const response = await request.post('/api/admin/projects', {
    headers: bearer(e2eConfig.adminToken),
    data: { githubOrg: repo.split('/')[0], installationId, repo, name: repo },
  });
  return CreatedProject.parse(await json(response)).token;
}

export async function getBuild(
  request: APIRequestContext,
  token: string,
  buildId: string,
): Promise<BuildBody> {
  return BuildBody.parse(
    await json(await request.get(`/api/builds/${buildId}`, { headers: bearer(token) })),
  );
}

export async function listSnapshots(
  request: APIRequestContext,
  token: string,
  buildId: string,
): Promise<SnapshotsBody['snapshots']> {
  const response = await request.get(`/api/builds/${buildId}/snapshots`, {
    headers: bearer(token),
  });
  return SnapshotsBody.parse(await json(response)).snapshots;
}

/** What the build knows of its stories: descriptions, args and the props of their components. */
export async function getBuildStories(
  request: APIRequestContext,
  token: string,
  buildId: string,
): Promise<z.infer<typeof BuildStoriesBody>> {
  const response = await request.get(`/api/builds/${buildId}/stories`, { headers: bearer(token) });
  return BuildStoriesBody.parse(await json(response));
}

export async function getImage(
  request: APIRequestContext,
  token: string,
  hash: string,
): Promise<{ contentType: string | undefined; body: Buffer }> {
  const response = await request.get(`/api/images/${hash}`, { headers: bearer(token) });
  if (!response.ok()) throw new Error(`GET /api/images/${hash} answered ${response.status()}`);
  return { contentType: response.headers()['content-type'], body: await response.body() };
}

function redirectTarget(response: Awaited<ReturnType<APIRequestContext['get']>>): URL {
  const location = response.headers().location;
  if (response.status() !== 302 || location === undefined) {
    throw new Error(`${response.url()} answered ${response.status()}, not a redirect`);
  }
  return new URL(location, response.url());
}

/**
 * Sign `request` in as whoever the GitHub stub signs in next (octocat unless told otherwise),
 * following the OAuth round trip by hand: the callback is sent to the Worker `request` talks to
 * even when `PUBLIC_URL` (where GitHub sends the browser back) is another origin, such as a Vite
 * dev server. The session cookie stays in `request`'s cookie jar.
 */
export async function signInThroughStub(request: APIRequestContext): Promise<void> {
  const start = await request.get('/api/auth/github?returnTo=/', { maxRedirects: 0 });
  const authorize = await request.get(redirectTarget(start).href, { maxRedirects: 0 });
  const callback = redirectTarget(authorize);
  const done = await request.get(`${callback.pathname}${callback.search}`, { maxRedirects: 0 });
  redirectTarget(done);
}

/**
 * Sign `request` in as octocat whoever the stub would sign in next, by answering the login with the
 * code the stub gives octocat. For a spec that runs beside review.spec.ts, which changes who is next.
 */
export async function signInAsOctocat(request: APIRequestContext): Promise<void> {
  const start = await request.get('/api/auth/github?returnTo=/', { maxRedirects: 0 });
  const state = redirectTarget(start).searchParams.get('state') ?? '';
  const query = new URLSearchParams({ code: 'code-octocat', state }).toString();
  redirectTarget(await request.get(`/api/auth/github/callback?${query}`, { maxRedirects: 0 }));
}

/**
 * Approve every pending change of a build as the signed-in reviewer. Session writes must carry
 * the `Origin` of `PUBLIC_URL` (ADR 0015), as the review UI's do.
 */
export async function approveAll(
  request: APIRequestContext,
  publicUrl: string,
  buildId: string,
): Promise<void> {
  const response = await request.post(`/api/builds/${buildId}/approve-all`, {
    headers: { Origin: publicUrl },
  });
  await json(response);
}
