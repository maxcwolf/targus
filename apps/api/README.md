# @targus/api

The targus service: one Cloudflare Worker (Hono, Drizzle on D1, R2) that serves the JSON API
under `/api/*` and the built review UI (`apps/web/dist`) for every other path. Design:
[docs/plan.md](../../docs/plan.md) sections 5.2, 6 and 9; layering: [AGENTS.md](../../AGENTS.md).

```
src/routes/        HTTP only: parse with a core zod contract, call one service, map the result
src/middleware/    requestLogger (request id, one log line), projectAuth / adminAuth (bearer),
                   sessionAuth / readerAuth (cookie), cookies, JSON body parsing
src/logging/       the request log line: its fields, and the ServiceLog services warn through
src/services/      use-cases; the only place rules live outside packages/core
src/ports/         the repository interfaces and record types the services are written against,
                   and the paging rules every implementation shares
src/repositories/  D1 via Drizzle (projects, builds + snapshots, approvals, images, files,
                   storybooks, users, sessions, org membership cache)
src/postgres/      the same repositories on Postgres, for a container host (ADR 0044): schema,
                   one repository per port, createPostgresRepositories(db)
src/storage/       R2ImageStore and S3ImageStore (bytes in R2 or an S3 bucket, "missing" answered
                   by the images table), R2FileStore and S3FileStore (the files of a project)
src/adapters/      Clock, IdGenerator, tokens, GitHub App client (Octokit or no-op), GitHub OAuth,
                   console Logger
src/app.ts         createApp(deps): the Hono app from plain dependencies (ADR 0023)
src/jobs.ts        runJobs(deps): the work no request asks for (ADR 0060)
src/composition.ts AppDeps, and the platform-free adapters (clock, ids, GitHub) for a config
src/cloudflare/    the Worker edge: bindings, env -> deps (D1, R2 or S3), and the Worker entry
                   (requests and Cron Triggers)
```

## Routes

| Route                                                | Auth                     | Purpose                                                                                                                  |
| ---------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/health`                                    | none                     | Liveness and version                                                                                                     |
| `POST /api/admin/projects`                           | `ADMIN_TOKEN`            | Create a project (and its org); returns the token once                                                                   |
| `POST /api/admin/projects/installation`              | `ADMIN_TOKEN`            | Record the App installation of a project's account (ADR 0053)                                                            |
| `POST /api/admin/projects/token`                     | `ADMIN_TOKEN`            | One new token in place of all of a project's; returned once                                                              |
| `GET /api/auth/github?returnTo=`                     | none                     | Start GitHub login: state cookie, 302 to GitHub                                                                          |
| `GET /api/auth/github/callback`                      | state cookie             | Finish login: session cookie, 302 to `returnTo`, with `?signin=` and why when it failed                                  |
| `POST /api/auth/logout`                              | session                  | Delete the session and clear the cookie (204)                                                                            |
| `GET /api/me`                                        | session                  | The signed-in GitHub user                                                                                                |
| `GET /api/projects`                                  | session                  | Projects of the orgs the user belongs to                                                                                 |
| `GET /api/projects/:id`                              | session                  | The project, its settings, and `readOnlyReason` when GitHub says they cannot push                                        |
| `PATCH /api/projects/:id`                            | session, repo write      | Change `name`, `defaultBranch`, `maxDiffPixels`, `prComments`                                                            |
| `DELETE /api/projects/:id`                           | session, repo write      | Delete it; the body repeats the repository: `{ "repo": "owner/name" }`                                                   |
| `GET /api/projects/:id/tokens`                       | session                  | Its tokens, revoked ones too; never the token itself                                                                     |
| `POST /api/projects/:id/tokens`                      | session, repo write      | A further token, `{ "name": "CI" }`; returned once                                                                       |
| `DELETE /api/projects/:id/tokens/:tokenId`           | session, repo write      | Revoke a token                                                                                                           |
| `GET /api/projects/:id/notifications`                | session                  | Its Slack channels and webhooks, addresses masked                                                                        |
| `GET /api/projects/:id/notifications/comment-access` | session                  | Whether the App may comment on its pull requests; asks GitHub                                                            |
| `POST /api/projects/:id/webhooks`                    | session, repo write      | Add one: `{ kind, name, url, events }`. A Slack one is tried first; the secret is returned once                          |
| `PATCH /api/projects/:id/webhooks/:webhookId`        | session, repo write      | Change its `name` and `events`                                                                                           |
| `DELETE /api/projects/:id/webhooks/:webhookId`       | session, repo write      | Remove it                                                                                                                |
| `POST /api/projects/:id/webhooks/:webhookId/test`    | session, repo write      | Send a test message now; `lastDelivery` says how it went                                                                 |
| `GET /api/installations`                             | session                  | Accounts the user can add projects to, and the App's install link                                                        |
| `GET /api/installations/:id/repos?search=`           | session                  | Repositories the installation and the user both see, each with its project if it has one                                 |
| `POST /api/installations/:id/projects`               | session, repo write      | Create a project for one of them; returns the token once (ADR 0049)                                                      |
| `GET /api/projects/:id/builds?limit=`                | session                  | Builds, newest first, with summary and counts (limit 1..100); filters below                                              |
| `GET /api/projects/:id/branches`                     | session                  | The branches built lately, the last one first, for a picker                                                              |
| `GET /api/projects/:id/library?platform=`            | session                  | Every accepted story of the default branch, or what a branch or build captured                                           |
| `GET /api/projects/:id/images/:hash/thumbnail`       | session                  | The thumbnail of an image the project uploaded, or the image itself when it has none                                     |
| `GET /api/projects/current`                          | project token            | The token's project; the CLI checks its token with it                                                                    |
| `POST /api/builds`                                   | project token            | Open a build: baseline and approved hashes, missing images and thumbnails                                                |
| `PUT /api/images/:hash`                              | project token            | Upload a PNG (`Content-Type: image/png`, at most 25 MB)                                                                  |
| `PUT /api/images/:hash/thumbnail`                    | project token            | Upload a small version of it: a PNG of at most 480x520 pixels (ADR 0068)                                                 |
| `GET /api/images/:hash`                              | session or project token | Read a PNG                                                                                                               |
| `POST /api/builds/:id/results`                       | project token            | Submit story results; stores snapshots, creates check run                                                                |
| `POST /api/builds/skip`                              | project token            | Let the check of a commit without a build pass (ADR 0058), or fail it with `"outcome": "failed"` (ADR 0069)              |
| `GET /api/builds/:id`                                | session or project token | Build (with `checkRunId`), its status summary and counts, and a newer build if there is one                              |
| `GET /api/builds/:id/snapshots`                      | session or project token | Snapshots of a build                                                                                                     |
| `PUT /api/builds/:id/stories`                        | project token            | Keep the details of the build's stories (`BuildStories`, at most 1 MB)                                                   |
| `GET /api/builds/:id/stories`                        | session or project token | Read them; 404 when the build has none                                                                                   |
| `POST /api/builds/baseline`                          | project token            | The baseline such a build would get: the system it ran on (ADR 0069) and which of its stories may be left out (ADR 0064) |
| `PUT /api/builds/:id/modules`                        | project token            | Keep what the build was bundled from (`SourceModules`, gzipped, at most 2 MB)                                            |
| `GET /api/builds/:id/modules`                        | project token            | Read it; 404 when the build has none                                                                                     |
| `POST /api/storybooks`                               | project token            | Open a commit's Storybook from its list of files; answers the hashes to send                                             |
| `PUT /api/files/:hash`                               | project token            | Upload one of its files (at most 25 MB)                                                                                  |
| `POST /api/storybooks/:id/complete`                  | project token            | Show the Storybook; 400 while a file is missing                                                                          |
| `GET /api/projects/:id/storybook?sha=&branch=`       | session                  | The commit's Storybook, else the branch's newest, with a link to its files                                               |
| `GET /api/storybook-files/:token/*`                  | the token                | One file of a published Storybook, sandboxed, for a frame; a tab is redirected (ADR 0052)                                |
| `POST /api/snapshots/:id/review`                     | session                  | `{ "decision": "approve" \| "deny" \| "undo" }`, a denial with an optional `reason`; updates the check run               |
| `POST /api/builds/:id/review`                        | session                  | One decision on several `snapshotIds`; with `onlyPending`, decided ones are left alone and counted in `skippedCount`     |
| `GET /api/builds/:id/comments`                       | session                  | How many comments and unresolved threads each snapshot of a build has                                                    |
| `GET /api/snapshots/:id/comments`                    | session                  | The threads on a snapshot, and those carried over from earlier builds of the pull request or branch (ADR 0059)           |
| `POST /api/snapshots/:id/comments`                   | session                  | Open a thread: `{ "body" }`, plain text                                                                                  |
| `POST /api/comments/:id/replies`                     | session                  | Answer a thread, which opens a resolved one again                                                                        |
| `PATCH /api/comments/:id`                            | session                  | Change the text of your own comment                                                                                      |
| `PUT /api/comments/:id/resolved`                     | session                  | `{ "resolved" }`: resolve a thread, or open it again                                                                     |
| `PUT /api/snapshots/:id/quarantine`                  | session                  | `{ "reason", "allVariants"? }`: the snapshot's story holds no check of its platform back (ADR 0061)                      |
| `DELETE /api/snapshots/:id/quarantine`               | session                  | Release the story and the variants quarantined with it                                                                   |
| `GET /api/snapshots/:id/flakiness`                   | session                  | How often the story differed in recent builds, and what makes it look flaky                                              |
| `GET /api/projects/:id/quarantine`                   | session                  | The project's quarantined stories, with who, when, why and where each last differed                                      |
| `POST /api/builds/:id/approve-all`                   | session                  | Approve every pending change but quarantined ones; answers `approvedCount`, `skippedCount`                               |

Every body and response is a zod contract from `@targus/core`. A JSON body may have 64 KB, except
those of `POST /api/builds` and `POST /api/builds/:id/results`, which may have 5 MB and name at most
8,000 stories; a larger one answers 413. Results that name no story answer
400, since an empty build would mark every baseline story removed. Stories the run left out on purpose
are named in `skipped`, with a reason: they keep their baseline, where one that is just missing is
`removed`. When more than 5 stories and more than half of them are removed, the removed ones are
`pending` and can be reviewed. A build's
`summary.status` is `in_progress` (no conclusion, every count 0) until its results arrive, for two
hours at most (see [Jobs](#jobs)), then the fold of its snapshots; `counts` is how many snapshots are in each state. Both come from the tally stored on
the build row, so the builds list never reads snapshots. Every build has a `platform` (`ios`,
`android` or `web`; `ios` when the CLI sends none) and a `pixelRatio` (null when it sends none),
and a `target`, '' for a platform's only one. `notMeasured` says why stories taller than the screen
are cut off in the whole build, else it is null (ADR 0071). Its baselines, check run and library are per platform and
target (ADR 0036, ADR 0056). `build.checkRunId` is the build's check run, `targus/<platform>` or
`targus/<platform> (<target>)`, or null when none was created.

The baseline of a build is the best build on the nearest commit that has one (core's
`resolveBaseline`), else the latest of the same pull request or branch. It need not be signed off:
`acceptedImageHash` gives each story the last image that was accepted, so a story that failed, was
denied or is still pending keeps the one it had. The first whole build of the default branch has
`firstBuild: true`, and its new stories are approved by `targus` as it is stored. The library reads the
latest baseline of the default branch: `?platform=` names the platform, else it is the first of
`ios`, `android`, `web` that has one, and `?target=` the target, else '' or the first that has one. The
response has the `platform` and `target` read, and `platforms` and `targets` list what there is. An
unknown platform answers 400.

`?branch=` shows instead what the newest build with results of that branch captured, whatever its
outcome, and `?build=` what that build captured; a build has its own platform and target, so the other
parameters are then ignored, except `?basis=accepted`, which shows what is accepted as of that build.
`basis` says which it is: `accepted` or `captured`. Pull requests from a
branch count as that branch, except for the default branch, whose name a fork may use too. Each story
names its snapshot in the `build` shown, with its `state`, `review` and `error`. `width` and `height`
are null when the image is not the one that build captured: a denied change, say, is shown with its
baseline. `imageHash` is null only for a captured story that errored and has no baseline. `builds` are the newest
20 with results of the branch, platform and target shown, to pick one from, and `branches` is
what `GET /api/projects/:id/branches` answers: the branches of the newest 500 builds, 50 at most.

`GET /api/projects/:id/builds` takes the filters `branch`, `platform`, `status` and `pr` (a pull
request's number). A build has to match all of them; send them again with each `cursor`.

Errors are `{ "error": { "code", "message", "requestId" } }`, with the
code mapped to a status in `src/errors.ts`; `requestId` is the request's `x-request-id` (see
[Logging](#logging-and-request-ids)).

"session or project token": a request with an `Authorization` header is authenticated as a
project token (the CLI), any other by its session cookie (the review UI, including its `<img>`
tags). A project token never sees another project's builds (404). A reviewer sees a project only
while they are a member of its GitHub org (ADR 0053): an org is a GitHub account id, membership is
asked of GitHub through its App installation for the login the account has now, and the answer is
cached in `org_memberships`, a yes for an hour and a no for a minute. Signing in again forgets every
no. An org without an installation is visible to nobody. `GET /api/projects` and
`GET /api/installations` ask about ten orgs a request at most and answer `incomplete: true` when
there are more to ask about; the next request goes on from there. A build outside the reviewer's orgs answers 403; an image they may not read
answers 404, like one that does not exist.

"repo write" in the table: the member can also push to the repository, asked of GitHub on every such
request.

Images are stored once per hash and shared by every project, so `project_images` records which
project uploaded which hash, and that record, not the hash, is what grants access. A project
token reads only images that project uploaded (404 otherwise, like one that does not exist);
`POST /api/builds` lists as missing every hash the project has not uploaded itself, even when
another project already stored it (the upload then answers `stored: false`); and
`POST /api/builds/:id/results` answers 400 when a result names an `imageHash` or `diffHash` the
project did not upload. A reviewer reads an image when a project of an org they belong to uploaded
it: one query lists every org whose projects uploaded the hash, with the reviewer's cached
membership of each, and the membership rule above decides, with no cap on how many projects or
orgs share the hash. Baselines and diffs pass the same way: the CLI uploads every diff, a baseline
is an earlier capture of the same project, and migration 0003 backfilled all three hashes of every
snapshot recorded before `project_images` existed.

`POST /api/builds` is safe to retry when the body carries an `idempotencyKey` (ADR 0027), as
`targus run`'s always does: a key the project already used answers 201 with the build it opened,
that build's baseline and the hashes still missing now, and opens nothing; the same key with
another sha, branch, PR, merge base, trigger, device, appearance, platform, target, runtime or pixel
ratio answers 409 `conflict`. The key is stored
in `builds.idempotency_key`, unique per project (migration 0007). Without a key every request
opens a new build.

`POST /api/builds/:id/results` is safe to retry too (ADR 0031): the build stores the SHA-256 of
the request that completed it (`builds.results_digest`, migration 0009), and the same request sent
again answers 200 with the build's summary as of now, creating the check run if the first attempt
could not; any other results for a completed build answer 409 `conflict`.

A check GitHub could not be told of stays due in `builds.check_due_at` (migration 0015) and is sent
again by the next review of the build and by the next `GET /api/builds/:id`, which says so in
`checkOutdated`. The hourly [job](#jobs) sends the ones nobody opens. An
approval also reaches the later builds that show the same change, and undoing or denying takes it from
them again (ADR 0059).

Each result of `POST /api/builds/:id/results` names the `baselineHash` the CLI diffed against:
the baseline `POST /api/builds` returned for the story, or null when there was none (a result
without one has `diffRatio` and `diffHash` null). The server classifies against the baseline it
works out at submit, which a review of the baseline build can move while the run is open. When
the two differ, it drops the CLI's ratio and diff image and classifies by hash alone, stores its
own baseline, and logs a `baseline_moved` warning (ADR 0032).

`approvedImages` in the answer to `POST /api/builds` has, for a capture that is neither its story's
baseline nor approved in its place, the images that were approved last in its place, at most five, the
newest last. A result whose capture is the same picture as one of them within the pixel limit names that
image in `matchedApprovalHash`, and is approved with it if the approval still stands. The snapshot then
keeps the hash, so that undoing, denying or giving that approval again reaches it (ADR 0056).

Reviews: only `changed` and `new` snapshots of a build that has its results can be reviewed, and
`removed` ones of a build that lost most of its stories (409 otherwise); repeating a decision is
a no-op. Approving records the snapshot's hash pair in
`approvals`, so later builds carry it forward (plan.md section 6, rule 3); denying removes that
pair's approval. After each decision the build's status and tally are recomputed and its check
run is updated (best effort: a GitHub failure is logged, the review is kept).

### Tokens and deleting a project

A project has any number of tokens, each with a name, so CI can move to a new one before the old one
is revoked. A token is shown once, when it is made. `lastUsedAt` is accurate to about an hour.
Someone who can push to the repository makes and revokes tokens on the project's settings page. When
nobody can, the admin replaces them all:

```sh
curl -s https://<targus host>/api/admin/projects/token \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"repo":"my-org/my-app"}'
```

A deleted project is gone from every route at once, and its repository can have a new project. Links to
its Storybook stop working too; a browser that had it open may keep its files for up to four hours. Its
rows and images are kept, marked with `projects.deleted_at`; nothing purges them but the
[retention job](#jobs), by the same rules as for any project.

### Sessions and headers

Sessions (ADR 0011, ADR 0015): `targus_session` holds the session id, signed with
`SESSION_SECRET`, `HttpOnly`, `SameSite=Lax`, `Path=/`, 30 days, `Secure` when `PUBLIC_URL` is
https. D1 stores only the SHA-256 of the id (`sessions.id_hash`), so a copy of the database
holds no usable session. Each sign-in deletes every expired session.
The OAuth `state` travels in a signed 10-minute `targus_oauth_<start of the state>` cookie, one per
sign-in. When `PUBLIC_URL` is https, both names start with `__Host-`, so another subdomain cannot
set them.

CSRF (ADR 0015): a POST, PUT, PATCH or DELETE authenticated by the session cookie must be
same-origin. Its `Origin` header, when sent, must equal the origin of `PUBLIC_URL`, and its
`Sec-Fetch-Site`, when sent, must be `same-origin`; a write with neither header, or failing
either check, answers 403 `forbidden`. A read gets 403 when `Sec-Fetch-Site` says it is for another
page, unless it is for a tab, as when somebody follows a link (ADR 0052). A request with an
`Authorization` header (the CLI) is not checked, since another site cannot make a browser send one. So
`PUBLIC_URL` must be the origin the browser is on: when the review UI runs from the Vite dev
server (`yarn workspace @targus/web dev`, which proxies `/api` to `TARGUS_API_URL`, by default
this Worker on `http://localhost:8787`), set `PUBLIC_URL=http://localhost:5173` in `.dev.vars`,
or approving and denying answer 403.

Image responses carry `Content-Type: image/png`, set by the route rather than read from R2, and are
cached for a day, privately; signing out clears the browser's cache. Every answer has
`X-Content-Type-Options: nosniff`, and `Cache-Control: no-store` unless its route says otherwise.
The review UI's pages are static assets that never reach the Worker: their headers, the content
security policy among them, are in [`apps/web/public/_headers`](../web/public/_headers). With a
GitHub Enterprise server, add the host of its avatars to `img-src` there.

## Published Storybooks

The routes of the `publishedStorybook` feature (ADR 0052); they answer 404 while it is off.
[`targus publish`](../../docs/reference/cli.md#targus-publish) sends the list of files of a built
Storybook (path, SHA-256, size; at most 2,000 files, 25 MB each, 150 MB together), uploads the ones
the project has not sent before, and completes it. Publishing the same files for the same commit and
branch again answers with the same Storybook.

The files run script that is not ours, on our own host. So every response of
`/api/storybook-files/` puts the page in a sandbox with an origin of its own, and the type of a file
comes from its extension, never from the upload (`src/routes/storybook-response.ts`). It is served to a
frame only: a tab is redirected to the review UI, and a browser that sends no `Sec-Fetch-Dest`, such as
any over plain http but for `localhost`, gets 403. The session is not read here, so the signed token
in the path is the permission: it opens one Storybook for four to eight hours, is given only to
members of the project's org, and must be kept out of logs and messages. Changing `SESSION_SECRET` ends every link.

A first visit to a story costs 28 to 42 requests to the Worker, each with a read of the Storybook's
row, and later ones are mostly cached for four hours. A thousand first visits are about a third of
the Workers free plan's 100,000 requests a day. Old ones are deleted, see [Jobs](#jobs).

The files are kept beside the images, in R2 or the S3 bucket, as `files/<project id>/<hash>`, and so
are the details of a build's stories, whose hash is `builds.stories_hash`.

## Jobs

The Cron Triggers of `wrangler.jsonc` run the jobs of `src/jobs.ts` (ADR 0060), times in UTC:

| Schedule            | Job                   | What it does                                                                  |
| ------------------- | --------------------- | ----------------------------------------------------------------------------- |
| every 5 minutes     | `notifications`       | Sends the messages that could not be sent before (ADR 0063)                   |
| every hour, at :17  | `abandoned-builds`    | Fails the builds that were opened over two hours ago and got no results       |
|                     | `due-checks`          | Sends the checks that are due, after the reviews the build is owed (ADR 0059) |
| every day, at 03:43 | both, and `retention` | Deletes what is older than `RETENTION_DAYS` and unused                        |
|                     | `old-notifications`   | Forgets what was told about branches nothing happened to for 90 days          |

A build that got no results for two hours is shown as `failed`, with `abandonedAt` and the check "The
run did not finish", even before the job has got to it. If its results come after all, they count.

Retention deletes the `unchanged` and `skipped` snapshots of old builds, the images only they
showed, old Storybooks, and the files that only those had or that were the thumbnail of such an
image. It never takes from a build that is accepted, waits for a review, is among the last 100
commits of the default branch, or is the baseline of a build that is not old. The newest build and
the baseline of a branch or pull request are safe too, until nobody has built it for
`RETENTION_DAYS` and the default branch has a baseline in their place. It keeps every image that was
approved or is part of a story's history, and the default branch's newest Storybook. A build it has
taken from has `prunedAt`, keeps its counts, and is no baseline any more.

What is not deleted is what fills the database in the end: an accepted build of 1,000 stories keeps its
1,000 rows, for ever.

One run deletes at most 10,000 snapshots, 2,000 images and 5,000 files, because D1 counts deleted rows as
written and its free plan stops at 100,000 a day. If a server builds more than that, add a
schedule: any but the first two runs all jobs of the last, such as `"43 */6 * * *"`. `RETENTION_DAYS=0` deletes
nothing.

Each job writes one line to the log, with `event: "job"`, its name, `counts`, and `error` when it
failed; the Cron Trigger is then shown as failed too. To run them by hand against a local Worker:

```sh
curl 'http://localhost:8787/cdn-cgi/handler/scheduled?cron=43+3+*+*+*'
```

## Notifications

What is told to Slack, webhooks and pull requests is written to `notifications` in the request that changed a
build (`services/announce.ts`), and sent once it has been answered
(`services/deliver-notifications.ts`, ADR 0063). A generic webhook hears of every build, a Slack channel of a
commit as a whole (`services/slack-news.ts`). A delivery that goes wrong writes a `job` line named
`deliver-notifications` with the id of the request. Addresses, secrets and answers are never logged.
[The guide](../../docs/guide/notifications.md) has the messages and how to check their signature.

## Logging and request ids

Every response carries an `x-request-id` header (a UUID from the `IdGenerator`; an id the client
sends is ignored), and every error body repeats it as `error.requestId`. Each request writes
exactly one JSON line to `console` (ADR 0020), which Workers Logs indexes by field:

```json
{
  "level": "info",
  "event": "request",
  "requestId": "6f1c…",
  "cfRay": "8f00abc-LHR",
  "method": "GET",
  "route": "/api/builds/:id",
  "status": 200,
  "durationMs": 12,
  "principal": "reviewer"
}
```

`route` is the matched pattern, not the path; `principal` is `none`, `project`, `reviewer` or
`admin`, never who. A failed request adds `error`: the `TargusError` code, or for an unexpected
error its message and stack (`level` is `error` for every 5xx). What a use-case noticed without
failing goes in `warnings`, as an event name with identifiers and counts:
`org_membership_unchecked` (see below), `org_installation_stale` (an org's installation is gone or on
another account, so nobody gets in until it is connected again), `org_account_unknown` (the account
of an org row could not be read, so the row was left alone), `installation_unchecked` ("New project"
could not ask about an installation), `sign_in_failed`, and `check_run_create_failed`, `check_run_update_failed`
and `check_run_id_not_stored` for the best-effort GitHub check-run calls. Headers, cookies, tokens, session ids, query strings,
bodies and image bytes are never logged. Search a user's report with
`wrangler tail --format json` locally or the Workers Logs query `requestId = "<id>"`.

An org whose membership cannot be checked (its App installation suspended, GitHub failing) never
breaks a request for other orgs, and never lets a reviewer in: `GET /api/projects` leaves that
org's projects out and lists the rest (`incomplete` for a reviewer who was in that org before), a read of one of its projects or builds answers 403 with
`your membership of <org> cannot be checked right now`, and an image is served only if another
of the reviewer's orgs uploaded it (404 otherwise). The request's line carries the orgs once, in
an `org_membership_unchecked` warning. A deleted installation is different: GitHub answers 404
when minting its token, which counts as "not a member".

The GitHub App's installation tokens are cached in memory, one per installation, for the life of
the isolate (`src/adapters/installation-token-cache.ts`). A token is reused until five minutes
before the expiry GitHub gave it, and dropped after a 401, so a warm isolate mints about one
token per installation per hour instead of one per GitHub call. A new isolate starts empty.

## Configuration

Vars live in `wrangler.jsonc` and are validated by `src/config.ts`:

| Name                     | Kind   | Default                  | Meaning                                                                                                   |
| ------------------------ | ------ | ------------------------ | --------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`             | var    | `http://localhost:8787`  | Review UI origin: links, and the CSRF check on session writes                                             |
| `MAX_DIFF_PIXELS`        | var    | `20`                     | Differing pixels an unchanged snapshot may have, unless its project says (ADR 0055)                       |
| `RETENTION_DAYS`         | var    | `90`                     | Days that data nothing needs is kept, at least 7; 0 is for ever. See [Jobs](#jobs)                        |
| `ADMIN_TOKEN`            | secret | unset                    | Bearer token for `/api/admin/*`; admin routes answer 401 without it                                       |
| `GITHUB_APP_ID`          | secret | unset                    | GitHub App id                                                                                             |
| `GITHUB_APP_PRIVATE_KEY` | secret | unset                    | GitHub App private key, PKCS#8 PEM                                                                        |
| `SESSION_SECRET`         | secret | unset                    | Signs the session cookies and Storybook links; session routes answer 401 without it                       |
| `GITHUB_CLIENT_ID`       | secret | unset                    | The GitHub App's OAuth client id                                                                          |
| `GITHUB_CLIENT_SECRET`   | secret | unset                    | The GitHub App's OAuth client secret                                                                      |
| `GITHUB_OAUTH_ORIGIN`    | var    | `https://github.com`     | Where login happens (`/login/oauth/*`)                                                                    |
| `GITHUB_API_ORIGIN`      | var    | `https://api.github.com` | GitHub REST API, for the user lookup and every App call                                                   |
| `FEATURES`               | var    | unset                    | Features to turn on or off, e.g. `library=off`; see [Feature flags](#feature-flags) (ADR 0048)            |
| `GITHUB_APP_SLUG`        | var    | unset                    | The App's URL name (`targus-review`); "New project" links to its install page when set                    |
| `S3_ENDPOINT`            | var    | unset                    | Origin of an S3-compatible service; images and files go to S3 instead of R2 when all five S3 vars are set |
| `S3_REGION`              | var    | unset                    | The bucket's region (`auto` for R2's S3 API)                                                              |
| `S3_BUCKET`              | var    | unset                    | The bucket that holds the images and files                                                                |
| `S3_ACCESS_KEY_ID`       | secret | unset                    | S3 access key id                                                                                          |
| `S3_SECRET_ACCESS_KEY`   | secret | unset                    | S3 secret access key                                                                                      |
| `S3_FORCE_PATH_STYLE`    | var    | `false`                  | `true` for path-style URLs (`endpoint/bucket/key`, MinIO); else virtual-hosted                            |

`GITHUB_OAUTH_ORIGIN` and `GITHUB_API_ORIGIN` exist so the e2e suite and local dev can point
login, membership checks and check runs at a stub GitHub instead of the real one.

Set the two GitHub App secrets together or not at all, and likewise the two OAuth secrets.
Set the five S3 variables (all but `S3_FORCE_PATH_STYLE`) together or not at all: with them the
API keeps images and files in that bucket with SigV4-signed requests, without them in the `IMAGES` R2
binding (ADR 0041). The `images` table in D1 still answers which hashes are missing, so moving
from one store to the other means copying the objects; their keys are the same.
The S3 key needs `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on the objects. Without
`s3:ListBucket` on the bucket S3 answers 403 instead of 404 for an object that is not there: uploads
work all the same, but reading an image that is missing is then an error. Give it that too. Each object is deleted with its
own request, so retention on S3 needs the paid Workers plan, which allows more than 50 a run.
Without the OAuth pair (or without `SESSION_SECRET`), `GET /api/auth/github` answers 501
`not_implemented`. Without them the no-op GitHub client is
used and no check runs are created. A project's org also needs an `installationId` for its
check runs. GitHub hands out PKCS#1 keys (`BEGIN RSA PRIVATE KEY`), but WebCrypto only imports
PKCS#8, so convert the key first:

```sh
openssl pkcs8 -topk8 -inform PEM -outform PEM -nocrypt -in app.private-key.pem -out app.pkcs8.pem
```

In production, set secrets with `wrangler secret put ADMIN_TOKEN` (and likewise for the GitHub
ones and `SESSION_SECRET`, e.g. `openssl rand -base64 32`). `yarn workspace @targus/api deploy`
builds the web app and deploys to <https://targus.targus-api.workers.dev>, passing that origin as
`PUBLIC_URL` (the D1 database and R2 bucket in `wrangler.jsonc` were created 2026-11-05; apply
new migrations with `wrangler d1 migrations apply targus --remote` before deploying). Migration
`0005_hashed_session_ids` drops and recreates `sessions`, so applying it signs every reviewer out
once. Migration `0012_foundation_data` has a check to run before it and a statement to repeat after
the deploy; ADR 0050 lists the steps. That version also refuses the builds of an older CLI, so raise
every pinned `@targus/cli` together with it.

### Feature flags

A feature that can be turned on or off is listed in `packages/core/src/features.ts` with a
default. `FEATURES` changes the defaults for one server, as a comma-separated list:

```sh
FEATURES="library=off"
```

A feature that is off has no routes (they answer 404) and no pages or links in the review UI,
which reads the flags from `GET /api/me`. A name the server does not know, or a setting other
than `on` or `off`, stops the server at start with a message, so a typo never leaves a feature in
a state nobody chose. Take a name out of `FEATURES` before deploying a version that no longer has
that flag.

| Feature              | Default | What it is                                                                                       |
| -------------------- | ------- | ------------------------------------------------------------------------------------------------ |
| `library`            | on      | Browse a project's accepted stories on the web, outside any build                                |
| `selfServeProjects`  | off     | Org members create projects from the review UI, through the GitHub App (ADR 0049)                |
| `publishedStorybook` | off     | Publish a commit's static Storybook and open it beside the captures (`targus publish`, ADR 0052) |
| `comments`           | on      | Reviewers comment on snapshots and give a reason when they deny one (ADR 0059)                   |

### GitHub App setup

One GitHub App provides login, org membership and the build's check, a commit status
(ADR 0007, ADR 0040). The production one is
`targus-review` (App ID 5630481, owned by @maxcwolf, installable on any account; registered
2026-11-05 with every secret below set on the Worker). To register another:

- **Callback URL**: `${PUBLIC_URL}/api/auth/github/callback`, for example
  `http://localhost:8787/api/auth/github/callback` locally.
- **Permissions**: Repository: Commit statuses (read and write), Metadata (read), and Pull requests
  (read and write) for the comment on pull requests. When you add that one to an App that is installed already,
  the owner of each account has to accept it on GitHub; everything else works meanwhile. Organization: Members
  (read), for the membership check. Without it GitHub cannot say who is a member, and nobody gets
  in. Metadata also answers who can read and push to a repository.
- "Request user authorization (OAuth) during installation" can stay off; users sign in from
  the review UI.
- The **client id** is on the App's settings page; generate a **client secret** there too. They
  are `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. The App id and private key are
  `GITHUB_APP_ID` and `GITHUB_APP_PRIVATE_KEY`.
- **Setup URL**: `${PUBLIC_URL}/setup`, with "Redirect on update" ticked. After someone installs
  the App or changes its repositories, GitHub sends them there with `?installation_id=`, and the
  review UI opens "New project" on that installation (ADR 0049).
- Set `GITHUB_APP_SLUG` to the App's URL name so "New project" can link to its install page.
- A member of the account then creates projects from the review UI. The admin route still works:
  install the App on the org and pass the org's `installationId` to it; `githubOrg` has to be the
  account that installation is on. For a project made without one, or after the App was installed
  anew, record the installation with `POST /api/admin/projects/installation`
  (`{ "repo", "githubOrg", "installationId" }`).

## Running locally

The quickest way is `yarn dev:local` from the repo root (see the root README, "Run it locally"): it runs this
Worker with `wrangler dev --var` test secrets, both GitHub origins pointed at the e2e GitHub stub,
a fresh local D1 and R2 under `e2e/.wrangler/local-<port>/` (the UI is built there too, so runs on different ports never share files), and a seeded project, and signs you in
as the stub's `octocat`. The pieces are shared with the e2e suite (`e2e/support/local-worker.ts`,
`e2e/support/github-stub.ts`); the command itself is `e2e/local.ts`, tested by
`scripts/dev-local.test.mjs`. Its `PUBLIC_URL` is the Worker's own origin
(`http://127.0.0.1:8900`). To use the Vite dev server instead, run
`yarn dev:local --public-url http://localhost:5173` and, beside it,
`TARGUS_API_URL=http://127.0.0.1:8900 yarn workspace @targus/web dev` (CSRF, above).

To run the Worker by hand against real GitHub, secrets for `wrangler dev` go in `apps/api/.dev.vars`, which is gitignored:

```sh
cat > apps/api/.dev.vars <<'EOF'
ADMIN_TOKEN=dev-admin-token
SESSION_SECRET=dev-session-secret
# Optional; without both, GitHub login answers 501.
# GITHUB_CLIENT_ID=Iv1.xxxxxxxxxxxxxxxx
# GITHUB_CLIENT_SECRET=...
# Optional; without both, check runs are skipped and nobody passes the membership check.
# GITHUB_APP_ID=123456
# GITHUB_APP_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
# Optional: a stub GitHub instead of the real one.
# GITHUB_OAUTH_ORIGIN=http://localhost:9999
# GITHUB_API_ORIGIN=http://localhost:9999
EOF

yarn workspace @targus/api db:migrate:local   # apply migrations/ to the local D1
yarn workspace @targus/web build             # the UI the Worker serves (optional for the API)
yarn workspace @targus/api dev               # http://localhost:8787
```

### Creating a project and a build with curl

```sh
B=http://localhost:8787

# 1. Create a project. Keep the token: it is shown once, and only its hash is stored.
curl -s $B/api/admin/projects \
  -H 'Authorization: Bearer dev-admin-token' -H 'Content-Type: application/json' \
  -d '{"githubOrg":"example-org","installationId":null,"repo":"example-org/example-app","name":"example-app"}'
TOKEN=...   # the "token" field of the response

# 2. Open a build. The response lists the image hashes the server still needs.
HASH=$(shasum -a 256 button.png | cut -d' ' -f1)
SHA=$(git rev-parse HEAD)
curl -s $B/api/builds -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"sha\":\"$SHA\",\"branch\":\"main\",\"prNumber\":null,\"mergeBaseSha\":null,\"ancestors\":[],
       \"trigger\":\"main\",\"device\":\"iPhone 17\",
       \"snapshots\":[{\"storyId\":\"button--primary\",\"imageHash\":\"$HASH\",\"width\":1179,\"height\":2556}]}"
BUILD=...   # the "build.id" field of the response

# 3. Upload each missing image (idempotent; the body's sha256 must equal the path hash).
curl -s -X PUT $B/api/images/$HASH -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: image/png' --data-binary @button.png

# 4. Submit the results, with the maxDiffPixels step 2 returned. The server recomputes each
#    state against the baseline and approvals; baselineHash is the baseline step 2 returned (none).
curl -s $B/api/builds/$BUILD/results -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"durationMs\":1200,\"maxDiffPixels\":20,\"results\":[{\"storyId\":\"button--primary\",
       \"state\":\"new\",\"imageHash\":\"$HASH\",\"width\":1179,\"height\":2556,\"baselineHash\":null,
       \"diffHash\":null,\"diffRatio\":null,\"error\":null,\"blank\":false}]}"

# 5. Read it back.
curl -s $B/api/builds/$BUILD -H "Authorization: Bearer $TOKEN"
curl -s $B/api/builds/$BUILD/snapshots -H "Authorization: Bearer $TOKEN"
```

## End-to-end suite

`yarn e2e` (from the repo root) runs the API against Playwright: the webServer in
`e2e/playwright.config.ts` deletes `e2e/.wrangler/state`, applies the migrations there
(`db:migrate:local --persist-to`), and starts `wrangler dev --persist-to e2e/.wrangler/state
--var ADMIN_TOKEN:e2e-admin-token`, so each run starts from an empty D1 and R2 and the admin
route works without a `.dev.vars`. `e2e/run.spec.ts` creates a project, then publishes the CLI's
fixture capture twice with `targus run --from-capture` (a `main` build and a PR build).

## Database

`src/db/schema.ts` is the source of truth for D1, and `src/postgres/schema.ts` for Postgres; each
exports the tables in the `schema/` folder beside it. A change is made in both. Then run
`yarn workspace @targus/api db:generate` and `db:generate:postgres`, and commit the new files in
`migrations/` and `migrations-postgres/`. The drift
test (`test/node/migration-drift.test.ts`, part of `yarn test`) fails when the schema and the
committed migrations disagree.

## Tests

`yarn workspace @targus/api test` runs every `src/**/*.test.ts` inside workerd against the
real local D1 and R2 bindings (with coverage), then the Node-side drift test. Route tests sign
in with `test/support/session.ts` (`signIn(login)` creates a user and a hashed session in D1 and
returns the signed `Cookie` value; `withCookie(cookie)` adds the review UI's `Origin`, as a
browser would, so writes pass the CSRF check) and inject GitHub fakes with `appWith(...)` from
`test/support/api.ts`; `src/flows/review-flow.test.ts` runs the review flow end to end against a
stubbed GitHub API.
