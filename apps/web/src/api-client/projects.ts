import {
  defaultBuildsPageLimit,
  type GetLibraryQuery,
  GetLibraryResponse,
  GetStoryHistoryResponse,
  ListBuildsResponse,
  ListProjectsResponse,
  type Platform,
} from '@targus/core/browser';

import { getJson } from './http.ts';

/** `GET /api/projects`: the projects of every org the reviewer belongs to. */
export function listProjects(): Promise<ListProjectsResponse> {
  return getJson('/api/projects', ListProjectsResponse);
}

/** Which page of builds to read: the newest without a cursor, else after a page's cursor. */
export interface BuildsPageRequest {
  readonly cursor?: string | undefined;
  readonly limit?: number;
}

/** The query's params that have a value, as the text after the "?". */
function queryText(params: Readonly<Record<string, string | undefined>>): string {
  const given = Object.entries(params).flatMap(([key, value]) =>
    value === undefined ? [] : [[key, value]],
  );
  return new URLSearchParams(given).toString();
}

/** `GET /api/projects/:id/builds`: one page, newest first, with the next page's cursor. */
export function listBuilds(
  projectId: string,
  { limit = defaultBuildsPageLimit, ...rest }: BuildsPageRequest = {},
): Promise<ListBuildsResponse> {
  const query = queryText({ limit: String(limit), ...rest });
  const path = `/api/projects/${encodeURIComponent(projectId)}/builds?${query}`;
  return getJson(path, ListBuildsResponse);
}

/**
 * `GET /api/projects/:id/library`: every story as it was last accepted on the default branch, or as
 * a branch's newest build, or one build, captured it.
 */
export function getLibrary(projectId: string, query: GetLibraryQuery): Promise<GetLibraryResponse> {
  const text = queryText(query);
  const path = `/api/projects/${encodeURIComponent(projectId)}/library`;
  return getJson(text === '' ? path : `${path}?${text}`, GetLibraryResponse);
}

/** One story of one platform and target: what a history is read by. */
export interface StoryRef {
  readonly storyId: string;
  readonly variant: string;
  readonly platform: Platform;
  readonly target: string;
}

/**
 * `GET /api/projects/:id/history`: the builds in which the story was anything but unchanged,
 * newest first, a page at a time: the newest without a cursor, else after a page's cursor.
 */
export function getStoryHistory(
  projectId: string,
  story: StoryRef,
  cursor?: string,
): Promise<GetStoryHistoryResponse> {
  const query = new URLSearchParams({ ...story, ...(cursor === undefined ? {} : { cursor }) });
  const path = `/api/projects/${encodeURIComponent(projectId)}/history?${query.toString()}`;
  return getJson(path, GetStoryHistoryResponse);
}
