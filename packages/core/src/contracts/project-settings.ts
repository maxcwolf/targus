import { z } from 'zod';

import { BranchName, ProjectSummary, RepoFullName } from './project.ts';

/** A name people read in a list: a project's, or a token's. */
const DisplayName = z.string().trim().min(1).max(100);

/** The most differing pixels a project may let pass: beyond this the check means nothing. */
export const maxAllowedDiffPixels = 100_000;

/** A project and its settings, as the settings page shows them. */
export const ProjectSettings = ProjectSummary.extend({
  /** Differing pixels a story may have and still be `unchanged`; null for the server's default. */
  maxDiffPixels: z.number().int().nonnegative().nullable(),
  /** Whether targus comments on the project's pull requests. */
  prComments: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type ProjectSettings = z.infer<typeof ProjectSettings>;

/** `GET` and `PATCH /api/projects/:id` response. */
export const GetProjectResponse = z.object({
  project: ProjectSettings,
  /** The limit that applies while the project's own `maxDiffPixels` is null. */
  defaultMaxDiffPixels: z.number().int().nonnegative(),
  /**
   * Why the reviewer may not change the project, in words to show. Null when they may, or when
   * GitHub did not say in time: every change is checked again.
   */
  readOnlyReason: z.string().min(1).nullable(),
});
export type GetProjectResponse = z.infer<typeof GetProjectResponse>;

/** `PATCH /api/projects/:id` request body: the settings to change, at least one. */
export const UpdateProjectRequest = z
  .strictObject({
    name: DisplayName,
    defaultBranch: BranchName,
    maxDiffPixels: z.number().int().nonnegative().max(maxAllowedDiffPixels).nullable(),
    prComments: z.boolean(),
  })
  .partial()
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), {
    message: 'name at least one setting to change',
  });
export type UpdateProjectRequest = z.infer<typeof UpdateProjectRequest>;

/** `DELETE /api/projects/:id` request body: the repository, typed out to confirm. */
export const DeleteProjectRequest = z.object({ repo: z.string().max(255) });
export type DeleteProjectRequest = z.infer<typeof DeleteProjectRequest>;

/** One of a project's tokens: everything but the token itself, which nobody can read back. */
export const ProjectToken = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** The token's last four characters; null for one made before they were kept. */
  hint: z.string().nullable(),
  /** The login of the reviewer who made it; null for one made with the admin token. */
  createdBy: z.string().min(1).nullable(),
  createdAt: z.iso.datetime(),
  /** Accurate to about an hour; null when it was never used. */
  lastUsedAt: z.iso.datetime().nullable(),
  /** A revoked token authenticates nothing. */
  revokedAt: z.iso.datetime().nullable(),
});
export type ProjectToken = z.infer<typeof ProjectToken>;

/** `GET /api/projects/:id/tokens` response, newest first, revoked ones included. */
export const ListProjectTokensResponse = z.object({ tokens: z.array(ProjectToken) });
export type ListProjectTokensResponse = z.infer<typeof ListProjectTokensResponse>;

/** `POST /api/projects/:id/tokens` request body. */
export const CreateProjectTokenRequest = z.object({ name: DisplayName });
export type CreateProjectTokenRequest = z.infer<typeof CreateProjectTokenRequest>;

/** `POST /api/projects/:id/tokens` response. `token` is the raw token, returned only here. */
export const CreateProjectTokenResponse = z.object({
  projectToken: ProjectToken,
  token: z.string().min(32),
});
export type CreateProjectTokenResponse = z.infer<typeof CreateProjectTokenResponse>;

/**
 * `POST /api/admin/projects/installation` request body: the App installation the account that owns
 * `repo` has now. `githubOrg` is that account's login, which must be the installation's: a mistyped
 * id would hand the project to another account.
 */
export const ConnectInstallationRequest = z.object({
  repo: RepoFullName,
  githubOrg: z.string().min(1).max(255),
  installationId: z.number().int().positive(),
});
export type ConnectInstallationRequest = z.infer<typeof ConnectInstallationRequest>;

/** `POST /api/admin/projects/token` request body: the project whose tokens one new one replaces. */
export const ResetProjectTokenRequest = z.object({ repo: RepoFullName });
export type ResetProjectTokenRequest = z.infer<typeof ResetProjectTokenRequest>;
