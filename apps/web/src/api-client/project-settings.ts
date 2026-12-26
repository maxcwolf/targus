import {
  type CreateProjectTokenRequest,
  CreateProjectTokenResponse,
  type DeleteProjectRequest,
  GetProjectResponse,
  ListProjectTokensResponse,
  type UpdateProjectRequest,
} from '@targus/core/browser';
import { z } from 'zod';

import { getJson, postJson, sendJson } from './http.ts';

function projectPath(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}`;
}

/** `GET /api/projects/:id`: the project's settings, and whether the reviewer may change them. */
export function getProject(projectId: string): Promise<GetProjectResponse> {
  return getJson(projectPath(projectId), GetProjectResponse);
}

/** `PATCH /api/projects/:id`: change the settings named; answers them all. */
export function updateProject(
  projectId: string,
  changes: UpdateProjectRequest,
): Promise<GetProjectResponse> {
  return sendJson('PATCH', projectPath(projectId), GetProjectResponse, changes);
}

/** `DELETE /api/projects/:id`: `repo` is the repository's name as the reviewer typed it. */
export async function deleteProject(projectId: string, repo: string): Promise<void> {
  const body: DeleteProjectRequest = { repo };
  await sendJson('DELETE', projectPath(projectId), z.null(), body);
}

/** `GET /api/projects/:id/tokens`: newest first, revoked ones too; never the tokens themselves. */
export function listProjectTokens(projectId: string): Promise<ListProjectTokensResponse> {
  return getJson(`${projectPath(projectId)}/tokens`, ListProjectTokensResponse);
}

/** `POST /api/projects/:id/tokens`: a further token, which only this answer contains. */
export function createProjectToken(
  projectId: string,
  name: string,
): Promise<CreateProjectTokenResponse> {
  const body: CreateProjectTokenRequest = { name };
  return postJson(`${projectPath(projectId)}/tokens`, CreateProjectTokenResponse, body);
}

/** `DELETE /api/projects/:id/tokens/:tokenId`: the token stops working at once. */
export async function revokeProjectToken(projectId: string, tokenId: string): Promise<void> {
  const path = `${projectPath(projectId)}/tokens/${encodeURIComponent(tokenId)}`;
  await sendJson('DELETE', path, z.null());
}
