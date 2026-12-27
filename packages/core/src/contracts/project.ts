import { z } from 'zod';

import { identifier, storable } from './text.ts';

/** A name people read in a list: a project's, a token's or a webhook's. */
export const DisplayName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(storable.pattern, storable.message);

/** `owner/name` on github.com. */
export const RepoFullName = z
  .string()
  .max(255)
  .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, 'expected a GitHub repository as owner/name');
export type RepoFullName = z.infer<typeof RepoFullName>;

/** What `git check-ref-format --branch` refuses, and a whole ref (`refs/heads/main`). */
const notABranch =
  /[\p{Cc} ~^:?*[\\]|\.\.|\/\/|@\{|\/\.|\.lock(\/|$)|^[-./]|[./]$|^refs\/|^(@|HEAD)$/u;

/**
 * The name of a branch, as it is typed. Builds are matched with it exactly, so one that no branch
 * can have would match none, without a word.
 */
export const BranchName = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((name) => !notABranch.test(name), 'expected the name of a branch alone, such as main');

/**
 * `POST /api/admin/projects` request body, authenticated by the admin token (plan.md section
 * 12: projects are created by a maintainer, not through a UI). Creates the org row when the
 * GitHub org is new. `installationId` is the GitHub App installation on that org; null means
 * check runs are skipped until it is set.
 */
export const CreateProjectRequest = z.object({
  githubOrg: identifier(255),
  installationId: z.number().int().positive().nullable(),
  repo: RepoFullName,
  name: identifier(255),
  defaultBranch: BranchName.default('main'),
});
export type CreateProjectRequest = z.infer<typeof CreateProjectRequest>;

/** The project token is returned exactly once; the server stores only its hash. */
export const CreateProjectResponse = z.object({
  project: z.object({
    id: z.string().min(1),
    orgId: z.string().min(1),
    repo: RepoFullName,
    name: z.string().min(1),
    defaultBranch: z.string().min(1),
  }),
  token: z.string().min(32),
});
export type CreateProjectResponse = z.infer<typeof CreateProjectResponse>;

/** A project as the review UI lists it and the CLI checks it: never the token hash. */
export const ProjectSummary = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  githubOrg: z.string().min(1),
  repo: RepoFullName,
  name: z.string().min(1),
  defaultBranch: z.string().min(1),
});
export type ProjectSummary = z.infer<typeof ProjectSummary>;

/**
 * `GET /api/projects/current` response: the project the bearer token belongs to, or 401. The
 * CLI asks before it captures, so a wrong token fails in seconds rather than after the capture.
 */
export const CurrentProjectResponse = z.object({ project: ProjectSummary });
export type CurrentProjectResponse = z.infer<typeof CurrentProjectResponse>;
