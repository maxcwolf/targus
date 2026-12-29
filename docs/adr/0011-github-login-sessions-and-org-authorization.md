# 0011. GitHub login with cookie sessions and org-membership authorization

## Status

accepted, amended by [0015](0015-same-origin-session-writes-and-hashed-session-ids.md), PR #10,
PR #24 and [0053](0053-access-follows-the-github-account.md)

## Amended by

The login, session and org-membership rules still hold. These parts of the text below were
overtaken:

- **The CSRF defence** ([ADR 0015](0015-same-origin-session-writes-and-hashed-session-ids.md)).
  `SameSite=Lax` plus JSON bodies is no longer the whole defence: a cookie-authenticated write
  must also be same-origin (`assertSameOrigin`), and the `sessions` table stores the SHA-256 of
  the session id, not the id.
- **Membership and cookies** ([ADR 0053](0053-access-follows-the-github-account.md)). Membership is asked for
  the logins the two accounts have now, a no is cached for a minute, the cookies are named
  `__Host-…` over HTTPS, and a sign-in that fails returns to a page instead of an error body.
- **Which images a reviewer may read** (2026-11-06, by code with no ADR of its own: PR #10,
  commit 44c9bc8; PR #24, commit 40e16aa). The read is no longer checked through snapshot
  hashes. A session may read an image when a project of an org the reviewer can access uploaded
  it, that is, has a `project_images` row for the hash (ADR 0014). `ImageRepository.uploaderOrgs(hash, userId)` lists, in one query,
  every org with a project that uploaded the hash, each with the reviewer's cached membership,
  and `canAccessOrg` (`apps/api/src/services/access.service.ts`) decides each org with the
  membership rule above, orgs with a cached answer first. Since PR #24 an org whose membership
  cannot be checked grants nothing and the next uploader org is tried
  (`reviewerMayRead` in `apps/api/src/services/image.service.ts`). A hash the reviewer may not
  read still answers 404.

## Date

2026-11-04

## Context

Reviewers sign in with GitHub (ADR 0001, plan.md section 5.2). The review routes, the image
download and the approve/deny actions need a principal the API can authorize against a
project's org (ADR 0007). The CLI keeps using project tokens, and both the CLI and the browser
read builds and images.

## Decision

- **Login** uses the targus GitHub App's OAuth flow (`GET /api/auth/github` →
  `/api/auth/github/callback`). The API exchanges the code, reads `GET /user`, upserts a `users`
  row keyed by GitHub id, and creates a `sessions` row that expires after 30 days.
- **The session** is the session id in a signed, HttpOnly, `SameSite=Lax` cookie
  (`targus_session`, HMAC with `SESSION_SECRET`). `SameSite=Lax` plus JSON bodies is the CSRF
  defence; there is no separate token. A signed short-lived cookie carries the OAuth `state`.
- **Authorization** is org membership: a reviewer may read and review a project when GitHub
  says they are a member of the project's org, asked through the App installation
  (`isOrgMember`) and cached per user and org for one hour in `org_memberships`. An org without
  an installation cannot be checked, so nobody can review it. A non-member gets 403. (ADR 0012
  adds personal accounts: the owner is the one member.)
- **Two kinds of principal** reach the read routes: a project token (the CLI) or a session (the
  browser). `GET /api/builds/:id`, `/snapshots` and `GET /api/images/:hash` accept either;
  writes stay single-principal (project token for CLI routes, session for review routes).
- **Images** are content-addressed and global, so a reviewer may read a hash only when a
  snapshot of a build of a project they can access references it; otherwise 404, never 403, so
  an unknown hash and a foreign one look the same.
- **GitHub origins are configuration** (`GITHUB_OAUTH_ORIGIN`, `GITHUB_API_ORIGIN`) so the e2e
  suite and local development can point the Worker at a stub (`e2e/support/github-stub.ts`)
  that answers the OAuth round trip, installation tokens, membership and check runs.

## Consequences

- No local login without a GitHub App or the stub; the API README documents both.
- Membership changes take up to an hour to apply; logging out does not clear the cache.
- A denied snapshot withdraws the carry-forward approval row (ADR 0004 rule 3), so a later
  build with the same hash pair is pending again rather than silently approved.

## Alternatives considered

- **Personal access tokens or basic auth**: no org check, secrets in the browser.
- **JWT sessions without a table**: cannot be revoked on logout; D1 rows are cheap.
- **Build-scoped image URLs** (`/api/builds/:id/images/:hash`): simpler authorization but every
  image request would read the build's snapshots; three hash indexes make the global route cheap.
- **A dev-login backdoor for local use**: a production code path that must never ship; a stub
  behind the origin vars exercises the real code instead.
