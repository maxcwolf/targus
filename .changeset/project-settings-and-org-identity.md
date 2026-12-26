---
'@targus/core': minor
---

Project settings and tokens have contracts: `ProjectSettings`, `UpdateProjectRequest`,
`DeleteProjectRequest`, `ProjectToken`, `CreateProjectTokenRequest` and their responses, and
`ConnectInstallationRequest` and `ResetProjectTokenRequest` for the admin. `ListProjectsResponse` and
`ListInstallationsResponse` add `incomplete`, `ListInstallationReposResponse` adds `truncated`, and
`ListInstallationReposQuery` takes a `search`; a body without the new fields still parses.

Breaking for anyone implementing `GitHubClient` (ADR 0053): `isOrgMember` takes the user as
`{ id, login }`, `AccessibleRepo` has `private`, `installationAccountId` is gone
(`installationAccount` has the id), and `repoPermissions` is new.
