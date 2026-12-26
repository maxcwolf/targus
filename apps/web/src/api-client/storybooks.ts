import { type GetStorybookQuery, GetStorybookResponse, StorybookIndex } from '@targus/core/browser';

import { getJson } from './http.ts';

/**
 * `GET /api/projects/:id/storybook`: the published Storybook of the commit, else the newest of the
 * branch, with a link to its files that works for a few hours (ADR 0052).
 */
export function getStorybook(
  projectId: string,
  query: GetStorybookQuery,
): Promise<GetStorybookResponse> {
  const search = new URLSearchParams();
  if (query.sha !== undefined) search.set('sha', query.sha);
  if (query.branch !== undefined) search.set('branch', query.branch);
  const path = `/api/projects/${encodeURIComponent(projectId)}/storybook?${search.toString()}`;
  return getJson(path, GetStorybookResponse);
}

/** The list of the stories of a published Storybook, read from its own files. */
export function getStorybookIndex(baseUrl: string): Promise<StorybookIndex> {
  return getJson(`${baseUrl}index.json`, StorybookIndex);
}
