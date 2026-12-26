import {
  ListQuarantineResponse,
  type QuarantineRequest,
  QuarantineResponse,
  StoryFlakiness,
} from '@targus/core/browser';

import { getJson, sendJson } from './http.ts';

const pathOf = (snapshotId: string): string => `/api/snapshots/${encodeURIComponent(snapshotId)}`;

/** `GET /api/projects/:id/quarantine`: the project's quarantined stories. */
export function listQuarantine(projectId: string): Promise<ListQuarantineResponse> {
  const path = `/api/projects/${encodeURIComponent(projectId)}/quarantine`;
  return getJson(path, ListQuarantineResponse);
}

/** `PUT /api/snapshots/:id/quarantine`: quarantine the story a snapshot shows, or change why. */
export function quarantineStory(
  snapshotId: string,
  request: QuarantineRequest,
): Promise<QuarantineResponse> {
  return sendJson('PUT', `${pathOf(snapshotId)}/quarantine`, QuarantineResponse, request);
}

/** `DELETE /api/snapshots/:id/quarantine`: release it, with the variants it is quarantined with. */
export function releaseStory(snapshotId: string): Promise<QuarantineResponse> {
  return sendJson('DELETE', `${pathOf(snapshotId)}/quarantine`, QuarantineResponse);
}

/** `GET /api/snapshots/:id/flakiness`: how steady the story of a snapshot was lately. */
export function getFlakiness(snapshotId: string): Promise<StoryFlakiness> {
  return getJson(`${pathOf(snapshotId)}/flakiness`, StoryFlakiness);
}
