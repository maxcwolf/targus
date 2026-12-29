# 0053. Access follows the GitHub account and the repository

## Status

accepted

## Date

2026-12-26

## Context

Who may open a project was decided by comparing logins: the org's, stored when its first project was
made, and the reviewer's, stored when they signed in. GitHub logins change hands. Three things
followed from that.

- After an org renamed itself, whoever took its old login could install the App there, create a
  project, and become the member the old org's projects were checked against.
- After an account reinstalled the App, its installation id was new, nothing stored it, and nobody
  could open its projects again. The same went for a project an admin had made before the App was
  installed: neither route could record the installation later.
- `GET /orgs/{org}/members/{username}` answers 302, not 204, when the App may not see the members,
  and following it asked a public endpoint that answered another question.

Creating a project was open to every member of an org (ADR 0049). GitHub shows a member only the
private repositories they were given, so targus told more than GitHub does: every private name, and
a token that can set the check of a repository its holder cannot even read. A token could not be
revoked, nor a project deleted. ADR 0050 added the tables for both.

A listing asked GitHub about every org on the server, a refusal was cached as long as an acceptance,
and a failed sign-in ended on JSON.

## Decision

**An org is a GitHub account id.** `orgs.github_account_id` is its identity. The login and the
installation id are what GitHub said last; they are refreshed from the installation
(`GET /app/installations/:id`) whenever access is asked about. Membership is asked for the login the
account has now and the login the reviewer's id has now, and only a 204 is a yes: redirects are not
followed. An installation that is gone, or on another account than the row's, lets nobody in, and
is logged as `org_installation_stale`.

**A row is given to an account only on proof.** When a member arrives from GitHub's install page, or
an admin names an installation, the account's row takes that installation:

- a row that has the account's id is the account's;
- a row without an id belongs to the account that its own installation is on. If that cannot be
  read, the row is left alone and the account gets a new one;
- a row with neither an id nor an installation is a login somebody typed. Only an admin connects
  one, with `POST /api/admin/projects`, or with `POST /api/admin/projects/installation` for a
  project that exists. Both require the login to be the installation's, so a mistyped id is a 400
  and not another account's access.

Two rows that turn out to be one account are made one: the projects move to the row with the id. The
cached memberships of an org are dropped when its account or installation changes.

**The repository decides what a member may do.** GitHub is asked with
`GET /repos/{repo}/collaborators/{user}/permission`, as the App:

| To                                                               | needs                                 |
| ---------------------------------------------------------------- | ------------------------------------- |
| open a project, its builds and settings, and review              | membership of the account             |
| see a private repository under "New project"                     | read access to the repository as well |
| create a project, change its settings or tokens, or delete it    | write access to the repository        |

The owner of a personal account has all of it. A private repository costs one question to GitHub, so
one listing asks about at most 25, says that it is `truncated`, and takes `?search=`. A repository
that the reviewer may not use and one that the App cannot see get the same answer, and so do an
installation that does not exist and one on an account the reviewer is not in.

**Tokens and deletion.** `GET`, `PATCH` and `DELETE /api/projects/:id` and `/api/projects/:id/tokens`
are session routes. A token has a name, is shown once, and stops working as soon as it is revoked;
its last use is recorded at most once an hour, so that a build does not cost a write per request.
Deleting a project needs the repository's name typed out, marks it deleted, and frees the repository
for a new project. An admin can replace all of a project's tokens
(`POST /api/admin/projects/token`), for when no member can.

**What is cached.** A yes is good for an hour and a no for a minute, and signing in forgets every no.
`GET /api/projects` and `GET /api/installations` ask about at most ten orgs a request, those the
reviewer was in before first, trust a no for an hour, and say `incomplete` when there are more. The
next request asks about others, starting somewhere else each time, so orgs that can never be checked
(a suspended installation) do not keep the rest from their turn.

**The browser.**

- The pages have a content security policy (`apps/web/public/_headers`): scripts and requests to our
  own host only, images from there and from GitHub's avatars, frames of our own host (the published
  Storybook, ADR 0052), and nobody may frame the pages. There is no `unsafe-inline` and no
  `unsafe-eval`, so zod runs without its compiler. API answers are not pages: they get `nosniff` and
  `no-store` unless the route says otherwise, and no frame rule, which would block the Storybook.
- Over HTTPS the cookies are named `__Host-…`, which a sibling subdomain cannot set. Each sign-in
  has a state cookie of its own, so two tabs can sign in at once.
- A sign-in that fails returns to the page it began on with `?signin=cancelled`, `expired` or
  `failed`, which the sign-in panel explains.
- Screenshots are cached for a day instead of a year, and signing out clears the browser's cache.

This amends ADR 0007 and ADR 0024 (how membership is asked and cached), ADR 0011 and ADR 0015 (the
cookies), and ADR 0049 (any member could create a project; a non-member learned the account's name).

## Consequences

### Positive

- A login that changes hands takes no access with it, and renames and reinstalls repair themselves
  when a member next arrives.
- targus shows nobody a repository that GitHub hides from them, and only someone who can already set
  a repository's commit status can get a token that does.
- A leaked token is a click, not a database edit.

### Negative

- Deploying this signs everybody out once, because the session cookie has another name on HTTPS.
- Checking access costs up to two more calls to GitHub an hour for each reviewer and org.
- Changing settings asks GitHub every time and is refused while GitHub is down.
- Someone removed from an org keeps access for up to an hour, as before.
- On a server with more than ten orgs a new reviewer's first list can be short. They are told, and
  "Check again" continues.
- An org row that nobody can prove to be theirs stays until an admin connects it.
- The avatar host is written into the policy. A GitHub Enterprise server's avatars show as a letter
  until its host is added to `_headers`.
- `style-src` and `font-src` name Google's font hosts until the font is served from our own.

## Alternatives considered

- **`GET /user/installations` and `/user/installations/{id}/repositories` with the reviewer's OAuth
  token.** One call would answer both listings exactly. The token would have to be stored, which is a
  secret with the reviewer's own rights that we do not keep today (ADR 0049).
- **Webhooks for installations and members.** Nothing would be stale, but it needs an endpoint, a
  secret and a way to catch up after missed deliveries. The checks above are needed without it too.
- **Ask that org owners manage projects.** Many teams' owners are not in the repository. Write access
  is what GitHub already asks of someone who sets a commit status.
- **Refuse an account whose login is on a row that cannot be proven.** It would block a new customer
  for the sake of a row that gives nobody access anyway.
