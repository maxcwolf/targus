import {
  TargusError,
  type CreateProjectTokenRequest,
  type CreateProjectTokenResponse,
  type ListProjectTokensResponse,
  type ProjectToken,
} from '@targus/core';

import type { NewProjectToken, Project } from '../ports/project-repository.ts';
import type { ProjectTokenRecord } from '../ports/project-token-repository.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';
import { requireProject, requireProjectWrite } from './project-access.service.ts';

type ManageDeps = Pick<
  ServiceDeps,
  'clock' | 'github' | 'ids' | 'log' | 'memberships' | 'projects' | 'projectTokens' | 'tokens'
>;

/** A new token: the secret, to show once, and what is stored of it. */
export async function issueToken(
  deps: Pick<ServiceDeps, 'ids' | 'tokens'>,
  name: string,
  createdBy: string | null,
): Promise<{ readonly token: string; readonly record: NewProjectToken }> {
  const token = deps.tokens.generate();
  const tokenHash = await deps.tokens.hash(token);
  return {
    token,
    record: { id: deps.ids.next(), name, tokenHash, hint: token.slice(-4), createdBy },
  };
}

function toProjectToken(record: ProjectTokenRecord): ProjectToken {
  return {
    ...record,
    createdAt: record.createdAt.toISOString(),
    lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
    revokedAt: record.revokedAt?.toISOString() ?? null,
  };
}

/** `GET /api/projects/:id/tokens`: every token of the project, never the token itself. */
export async function listProjectTokens(
  deps: ManageDeps,
  reviewer: Reviewer,
  projectId: string,
): Promise<ListProjectTokensResponse> {
  const project = await requireProject(deps, reviewer, projectId);
  return { tokens: (await deps.projectTokens.list(project.id)).map(toProjectToken) };
}

/** Store a new token for the project and answer it, the only time it can be read. */
async function addToken(
  deps: Pick<ServiceDeps, 'clock' | 'ids' | 'projectTokens' | 'tokens'>,
  project: Project,
  name: string,
  user: Reviewer['user'] | null,
): Promise<CreateProjectTokenResponse> {
  const { token, record } = await issueToken(deps, name, user?.id ?? null);
  const createdAt = deps.clock.now();
  await deps.projectTokens.create(project.id, record, createdAt);
  const { id, hint } = record;
  const createdBy = user?.login ?? null;
  const stored = { id, name, hint, createdBy, createdAt, lastUsedAt: null, revokedAt: null };
  return { projectToken: toProjectToken(stored), token };
}

/** `POST /api/projects/:id/tokens`: a further token; the project's others keep working. */
export async function createProjectToken(
  deps: ManageDeps,
  reviewer: Reviewer,
  projectId: string,
  { name }: CreateProjectTokenRequest,
): Promise<CreateProjectTokenResponse> {
  const project = await requireProjectWrite(deps, reviewer, projectId);
  return addToken(deps, project, name, reviewer.user);
}

/** `DELETE /api/projects/:id/tokens/:tokenId`: the token stops working at once. Idempotent. */
export async function revokeProjectToken(
  deps: ManageDeps,
  reviewer: Reviewer,
  projectId: string,
  tokenId: string,
): Promise<void> {
  const project = await requireProjectWrite(deps, reviewer, projectId);
  if (!(await deps.projectTokens.revoke(project.id, tokenId, deps.clock.now()))) {
    throw new TargusError('not_found', `no token ${tokenId}`);
  }
}

/**
 * `POST /api/admin/projects/token`: one new token in place of all the project's others, for an
 * operator who has to act on a lost or leaked token when no member can.
 */
export async function resetProjectTokens(
  deps: Pick<ServiceDeps, 'clock' | 'ids' | 'projects' | 'projectTokens' | 'tokens'>,
  repo: string,
): Promise<CreateProjectTokenResponse> {
  const project = await deps.projects.findByRepo(repo);
  if (project === null) throw new TargusError('not_found', `no project for ${repo}`);
  await deps.projectTokens.revokeAll(project.id, deps.clock.now());
  return addToken(deps, project, 'Set by an admin', null);
}
