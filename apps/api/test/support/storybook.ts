import {
  CompleteStorybookResponse,
  type CreateProjectResponse,
  GetStorybookResponse,
  type PublishStorybookRequest,
  PublishStorybookResponse,
} from '@targus/core';

import { sha256Hex } from '../../src/lib/sha256.ts';
import { appWithFeatures, bearer, call, createTestProject, postJson } from './api.ts';
import { sha } from './fixtures.ts';
import { createRecordingGitHub } from './github-recorder.ts';
import { withCookie } from './session.ts';

/** The app with published Storybooks on, and a GitHub for which only `octocat` is a member. */
export const storybookApp = appWithFeatures(
  { publishedStorybook: true },
  { github: createRecordingGitHub(['octocat']) },
);

export const encode = (text: string) => new TextEncoder().encode(text);

/** The files of a small Storybook, by path. */
export const smallStorybook: Readonly<Record<string, string>> = {
  'index.json': '{"v":5,"entries":{}}',
  'iframe.html': '<!doctype html><html><head><title>Preview</title></head><body></body></html>',
  'assets/iframe.js': 'export {};',
};

/** A publish request for `files`, by path. */
export async function publishRequest(
  files: Readonly<Record<string, string>> = smallStorybook,
  overrides: Partial<PublishStorybookRequest> = {},
): Promise<PublishStorybookRequest> {
  return {
    sha: sha('a'),
    branch: 'main',
    prNumber: null,
    storybookVersion: '10.0.0',
    files: await Promise.all(
      Object.entries(files).map(async ([path, text]) => ({
        path,
        hash: await sha256Hex(text),
        size: encode(text).length,
      })),
    ),
    ...overrides,
  };
}

/** `POST` JSON with a project token to the app that has published Storybooks on. */
export function postStorybook(path: string, token: string, body: unknown = {}): Promise<Response> {
  return postJson(path, token, body, storybookApp);
}

/** `PUT /api/files/:hash`, by default under the hash the bytes have. */
export async function putFile(token: string, text: string, hash?: string): Promise<Response> {
  return call(
    `/api/files/${hash ?? (await sha256Hex(text))}`,
    {
      method: 'PUT',
      headers: { ...bearer(token), 'content-type': 'text/html' },
      body: encode(text),
    },
    storybookApp,
  );
}

/** Publish `files` as the CLI does: open, upload, complete. Answers with the Storybook's id. */
export async function publish(
  token: string,
  files: Readonly<Record<string, string>> = smallStorybook,
  overrides: Partial<PublishStorybookRequest> = {},
): Promise<string> {
  const request = await publishRequest(files, overrides);
  const opened = await postStorybook('/api/storybooks', token, request);
  const { storybook } = PublishStorybookResponse.parse(await opened.json());
  for (const text of Object.values(files)) await putFile(token, text);
  const completed = await postStorybook(`/api/storybooks/${storybook.id}/complete`, token);
  return CompleteStorybookResponse.parse(await completed.json()).storybook.id;
}

/** A project of an org whose membership can be checked. */
export function installedProject(): Promise<CreateProjectResponse> {
  return createTestProject(42);
}

/** `GET /api/projects/:id/storybook` with a session. */
export function getStorybookOf(
  projectId: string,
  cookie: string,
  query = 'branch=main',
): Promise<Response> {
  const path = `/api/projects/${projectId}/storybook?${query}`;
  return call(path, { headers: withCookie(cookie) }, storybookApp);
}

/** The Storybook a reviewer is shown for `query`; throws when there is none. */
export async function shownStorybook(projectId: string, cookie: string, query?: string) {
  const response = await getStorybookOf(projectId, cookie, query);
  const { storybook } = GetStorybookResponse.parse(await response.json());
  if (storybook === null) throw new Error('no Storybook was found');
  return storybook;
}
