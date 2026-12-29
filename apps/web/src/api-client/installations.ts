import {
  CreateProjectResponse,
  ListInstallationReposResponse,
  ListInstallationsResponse,
} from '@targus/core/browser';

import { getJson, postJson } from './http.ts';

function installationPath(installationId: number): string {
  return `/api/installations/${String(installationId)}`;
}

/** `GET /api/installations`: the accounts the reviewer can add projects to, and the install link. */
export function listInstallations(): Promise<ListInstallationsResponse> {
  return getJson('/api/installations', ListInstallationsResponse);
}

/**
 * `GET /api/installations/:id/repos`: the repositories the installation and the reviewer can see,
 * only those with `search` in their name when it is not empty.
 */
export function listInstallationRepos(
  installationId: number,
  search: string,
): Promise<ListInstallationReposResponse> {
  const query = search === '' ? '' : `?${new URLSearchParams({ search }).toString()}`;
  const path = `${installationPath(installationId)}/repos${query}`;
  return getJson(path, ListInstallationReposResponse);
}

/** `POST /api/installations/:id/projects`: a project for `repo`, with its token, shown once. */
export function createInstallationProject(
  installationId: number,
  repo: string,
): Promise<CreateProjectResponse> {
  return postJson(`${installationPath(installationId)}/projects`, CreateProjectResponse, { repo });
}
