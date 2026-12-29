# targus — visual review for React Native on-device Storybook

Status: v1 plan. Written 2026-11-04. Brought in line with the repository on 2026-11-06:

- **Built** means the code is on `main`.
- **Partly built** and **Not built** say what is missing.
- Items marked **Assumption** are defaults that are still open to change.

Section numbers and the rule numbers in section 6 are cited from code comments, so keep them
stable. The guards are in [engineering-standards.md](engineering-standards.md); its Planned
section lists the ones not built.

## 1. Goal

A Chromatic-equivalent for the _native_ Storybook of a React Native app. On every pull request
and every push to `main`, CI renders each story in an iOS simulator, screenshots it, compares
it with the accepted baseline, and publishes the result as a GitHub check. Engineers sign in
with GitHub, review each changed story side by side with its baseline, and approve or deny. The
check stays pending until every change is approved, so the repo can require it before merge.

First consumer: one team's Expo app (the pilot app). Design for any repo in that team's GitHub
org now, and for other GitHub orgs later without a rewrite. The proof of concept before the
pilot runs on a repository owned by a personal account (ADR 0012).

## 2. Agreed decisions

| Decision | Choice |
| --- | --- |
| Backend | Hosted service with a Chromatic-like review UI (ADR 0001) |
| Platforms (v1) | iOS only, one simulator, light mode, default font scale (ADR 0006) |
| Hosting | Cloudflare: one Worker (API + static web app), R2 (images), D1 (metadata) (ADR 0002) |
| Tenancy | Org-scoped data model from day one (ADR 0007); a personal account works as a single-member org (ADR 0012) |
| App binary | Native simulator app cached by Expo fingerprint; JS rebundled per run (ADR 0005) |
| Diffing | The CLI computes the diff on the CI runner; the server classifies each story from it (ADRs 0003, 0016) |
| Gating | GitHub check run `targus/ios` pending until all changes are approved; passes when clean |
| CI runner (pilot app) | CircleCI macOS, where the pilot app already builds and boots simulators |
| Capture | Full simulator screen via `simctl io screenshot`, status bar overridden (ADR 0006) |
| Triggers | PR builds and `main` builds; main auto-accepts PR approvals (ADR 0004) |
| Free tier | Applies to hosted services; CI minutes are the consumer's existing CI plan |

## 3. Non-goals for v1

Much of this has been built since v1. [Coming from Chromatic](guide/coming-from-chromatic.md) is the
current list of what targus has and what is missing.

- Web Storybooks. Planned in [web-plan.md](web-plan.md).
- Android, dark mode, font-scale modes, iPad. The data model carries a `variant` key so these
  slot in later. Dark mode and text sizes have: such a snapshot has a variant such as `dark` or `ax5`,
  any other has `default` (ADRs 0042, 0062).
- TurboSnap-style "only changed stories". Every story is captured every run.
- Chromatic's per-branch baseline ancestry across arbitrary branches. v1 baselines come from
  the PR's merge-base with the default branch.
- Comments, Slack notifications, Figma links, interaction tests.
- A self-serve project-creation UI. Projects are created by an admin API call
  (`POST /api/admin/projects`).

## 4. How it works end to end

```
Consumer's CI macOS job (pilot app: not built yet)      targus service (Cloudflare)
───────────────────────────────                      ───────────────────────────
1. fingerprint ─► restore cached .app
   (miss: eas build --local, save cache)
2. expo export:embed with Storybook on
   ─► swap main.jsbundle + assets into .app
3. targus run                                        (built)
   ├─ boot simulator, override status bar
   ├─ install + launch app (Storybook UI)
   ├─ host the Storybook channel on ws://localhost:7007
   ├─ ask app for story index
   ├─ for each story: select ─► wait rendered ─► settle ─► screenshot ─► hash
   ├─ no stories captured ─► fail, no build opened
   ├─ POST /api/builds (git metadata + snapshot list) ─► resolve baseline build
   │                                     ◄── baseline hashes + hashes this project has not uploaded
   ├─ download baselines that differ, diff locally (pixelmatch)
   ├─ PUT missing images + diff images to R2 (via API)
   └─ POST results (diff ratios, each with the ──► classify each story against the
      baseline it was diffed against)                 server's baseline, store,
                                                      create GitHub check run
                                                      (in_progress: "7 changes to review")

Engineer opens check link ─► web app (GitHub login) ─► approve / deny
                                                      ─► check run updated (success / failure)
Merge to main ─► main build ─► changes with a matching PR approval auto-accept
                              ─► main build becomes the next baseline
```

Steps 1 and 2 belong to the consumer's CI (section 8). They were proven by hand in the capture
spike (`spike/rebundle.sh`); targus does not ship them.

### Why diffing happens on the CI runner, not the server

Workers on the free plan have a small per-request CPU budget. Decoding two 3x retina PNGs and
running pixelmatch would exceed it. The CI runner is a macOS machine with idle cores, so the
CLI downloads only the baselines whose hash differs (usually a handful), diffs there, and
uploads results plus diff images (ADR 0003).

The server stays a thin metadata and storage layer, but it does not take the CLI's word for
the outcome. It derives each story's baseline from the baseline build, and it classifies each
story with `compareSnapshot` using the project's `maxDiffPixels` and its approvals. It
accepts only image hashes the project itself uploaded (ADRs 0014, 0016). What it still trusts
is what only the runner can measure: the differing pixels, the `unstable` and `blank` flags, and the
render error text.

Each result names the baseline its diff was measured against (`baselineHash`, the one
`POST /api/builds` offered). A reviewer can deny or approve a story on the baseline build while
a run is open, which moves that story's baseline. When the named baseline is not the one the
server compares with at submit, the server drops the CLI's ratio and diff image and classifies
by hash alone: a capture equal to the server's baseline is `unchanged`, any other is `changed`
and waits for review without a diff overlay, and a story whose baseline disappeared is `new`. So
a stored snapshot's state, ratio and diff always refer to its stored baseline, and a denied
change cannot pass as `unchanged` (ADR 0032).

Trade-off: a build cannot be re-diffed without re-running the capture.

## 5. Components

Monorepo, TypeScript end to end, Yarn 4 workspaces (the same toolchain the pilot app uses).

```
targus/
  packages/core        Built. Pure logic, no I/O: types, zod contracts, ports, diff, baseline
                       resolution, approval carry-forward, build status.
  packages/cli         Built. `targus` binary: device drivers (simctl, adb), Playwright for
                       the web, Storybook channel server, capture loop, git metadata, API
                       client, local HTML report.
  packages/react-native  Partly built. `withTargus` decorator (an error boundary that reports
                       render errors, and a reporter for `parameters.targus` delay and skip,
                       over the channel). The locked date is not built (section 7).
  apps/api             Built. Cloudflare Worker: Hono router, Drizzle + D1, R2 bindings, GitHub
                       App login and check runs. Also serves the built web app as static assets.
  apps/web             Built. React + Vite review UI (TanStack Router + Query), served by apps/api.
  e2e/                 Built. Playwright suites against a local Worker with a stubbed GitHub.
  examples/basic       Not built. Minimal Expo app for targus's own simulator tests.
  docs/
```

Tooling: strict TypeScript, Vitest, ESLint + Prettier, Changesets for versioning, a release
workflow that a maintainer starts by hand (ADR 0073), Wrangler for deploys,
`@cloudflare/vitest-plugin` for API tests against local D1 and R2. Architecture rules, code
standards, the test layers and the guards that enforce them are in
[engineering-standards.md](engineering-standards.md).

### 5.1 CLI (`packages/cli`)

Commands (built; `docs/reference/cli.md` has every flag):

- `targus capture --udid <id> --app <path.app> --out <dir>` captures every story to a directory
  with a `manifest.json`. Works offline. Useful on its own.
- `targus compare --current <dir> --baseline <dir> --out <dir>` produces a local HTML report.
  This replaces the March 2026 `.visual-screenshots` experiment.
- `targus run` does capture (or `--from-capture <dir>`), baseline lookup, diff, upload and
  publish in one go. This is what CI calls. The token comes only from `TARGUS_TOKEN`.

Internals:

- `DeviceDriver` port: `boot`, `install(appPath)`, `launch(bundleId, env)`,
  `isAppRunning(bundleId)`, `setStatusBar`, `screenshot`, `shutdown`, among others.
  `SimctlDriver` implements it for iOS and `AdbDriver`, in beta, for Android (ADR 0072).
- `StorybookChannel` port, implemented by `WsStorybookChannel`: a WebSocket server speaking
  Storybook's channel protocol. Storybook RN 10's app connects to it when `enableWebsockets` is
  on. The CLI emits `setCurrentStory` and waits for `storyRendered` or `storyUnchanged`; it
  asks for the index with `RN_GET_INDEX`. This was proven in the capture spike
  ([capture-spike.md](capture-spike.md)), and the deep-link fallback is no longer planned.
  `storyRendered` fires on React commit, not on paint, so the settle delay below is
  load-bearing.
- Settle logic (built): after `storyRendered`, wait `--settle` (default 300 ms) and screenshot.
  Then screenshot again after `--stability-gap` (default 150 ms) and compare. If the two
  differ, retry with a doubled settle up to `--attempts` (default 3) and mark the story
  `unstable`, rather than silently diffing noise. `unstable` never blocks the check, and its
  capture never becomes the baseline (ADR 0030).
  Per-story `parameters.targus.delay` and `parameters.targus.skip` (built, ADR 0022 and 0057):
  read from Storybook's `storyPrepared` event before the story renders; `delay` (0 to
  10 000 ms) replaces `--settle` for that story, and a `skip` story is not captured: it is submitted
  by name only, and keeps its baseline (ADR 0056). An invalid value makes the story an error.
- Empty capture refused (built): a capture with no stories, because the story index was empty
  or every story was skipped, fails before `POST /api/builds`, and the API answers 400 to results
  with no stories. Otherwise every baseline story would be `removed`. A collapsed but non-empty index
  makes a build that lost most of its stories, whose check waits for a reviewer (ADR 0056).
- Error detection (built): Storybook RN's error boundary emits nothing on the channel, so the
  `withTargus` decorator wraps each story in its own boundary and emits `targus/storyError`. The
  CLI records the error instead of a snapshot, and the build fails (ADR 0004, rule 6).
- Capture hygiene (built): single-colour captures are flagged `blank`, and duplicate-hash groups
  are listed in the capture manifest (`duplicateHashes`), so web-only or broken stories are visible.
- Git metadata (built): `sha`, `branch` and PR number (from CircleCI or GitHub Actions env, or
  flags), `mergeBase` with the default branch, and the first-parent ancestor list of the merge
  base (at most 100), so the server can find the nearest ancestor that has a build. A shallow
  clone is refused, because it has no merge base to find.
- Content addressing (built): every PNG is named by its SHA-256. The API answers "which of
  these hashes has this project not uploaded", and the CLI uploads only those, plus its diff
  images (ADR 0014).

### 5.2 API (`apps/api`)

Hono on Workers. Every body and response is a zod contract from `@targus/core`. The route table
below is the built one; `apps/api/README.md` has the full table.

| Route | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health` | none | Liveness and version |
| `POST /api/admin/projects` | admin token | Create a project (and its org when new); returns the project token once |
| `GET /api/projects/current` | project token | The token's project; `targus run` asks before capturing, so a bad token fails in seconds |
| `POST /api/builds` | project token | Create build, return baseline build + per-story baseline hashes + hashes this project has not uploaded, and images it has no thumbnail of |
| `PUT /api/images/:hash` | project token | Upload a PNG to R2 (idempotent) and record that this project uploaded it |
| `PUT /api/images/:hash/thumbnail` | project token | Upload a small version of an image the project uploaded (ADR 0068) |
| `POST /api/builds/:id/results` | project token | Submit per-story results and diff stats; the server classifies, stores and creates the check run |
| `GET /api/builds/:id`, `/snapshots` | session or project token | Review data |
| `POST /api/snapshots/:id/review` | session | approve, deny or undo; recomputes build status, updates check run |
| `POST /api/builds/:id/approve-all` | session | Bulk approve |
| `GET /api/images/:hash` | session or project token | Streams from R2 after an access check (ADRs 0011, 0014) |
| `GET /api/auth/github`, `/api/auth/github/callback`, `POST /api/auth/logout` | – | GitHub OAuth via the GitHub App (ADR 0011) |
| `GET /api/me`, `GET /api/projects`, `GET /api/projects/:id/builds`, `GET /api/projects/:id/branches` | session | Review data for the signed-in user; builds filter by `branch`, `platform`, `status` and `pr` |
| `GET /api/projects/:id/library` | session | Every story of the latest baseline of the default branch, with its accepted image; with `branch` or `build`, what was captured there |
| `GET /api/projects/:id/images/:hash/thumbnail` | session | That small version, or the image itself when there is none |
| `POST /webhooks/github` | signature | **Not built** (v1.1): `installation.created` creates an org row. Today the org row is created with the first project. |

GitHub integration uses one GitHub App (ADR 0011):

- **Login** (built): the App's OAuth flow. The session is a signed HttpOnly cookie backed by a
  `sessions` row. A reviewer may read and review a project when GitHub says they are a member
  of the project's org, asked through the App installation and cached per user and org for one
  hour in `org_memberships`. An org row without an installation can be reviewed by nobody.
- **Check runs** (built): an installation access token is minted from the App's private key,
  which is stored as a Worker secret, and cached in memory per installation until shortly
  before it expires. The check is named `targus/ios`. Its
  states: `in_progress` with "N changes awaiting review" while pending; `completed/success` when
  no change is pending or denied; `completed/failure` when any change is denied or a story
  errored. Without the App secrets the client is a no-op. Since ADR 0040 it is sent to GitHub
  as a commit status (`pending`, `success`, `failure`) whose link is the build's review page,
  so the check on a pull request opens the review directly.

### 5.3 Web app (`apps/web`)

Built. Mirrors Chromatic's review UX, trimmed to what v1 stores:

- Projects and builds list: status chips (Pending review, Accepted, Denied, Passed, Failed,
  In progress), branch, PR link, commit, platform, and counts of changed, new, removed, skipped,
  unstable and failed stories. A project without builds shows the commands for its first one.
- Build page: changes grouped by component title and by story, filters for Unreviewed / Approved /
  Denied / New / Removed / Errors / Unstable / Skipped, a search, "Verify changes" (primary; opens
  the first unreviewed change) and "Approve all" (with confirmation). Rows are rendered as they
  come near the screen, so a build of 2000 stories opens as fast as a small one.
- Snapshot page: Side-by-side, Diff overlay (pixelmatch output tinted), Slider, and
  Baseline/Current toggle; zoom; Approve and Deny; `j`/`k` to move between changes, `a` to
  approve, `d` to deny.
- Library page: every story of the latest baseline of the default branch, as a
  searchable grid grouped by component and one story at a time (`j`/`k`). It stands in for
  Chromatic's published Storybook, which an on-device Storybook cannot provide.
- The GitHub user's avatar and login are shown in the app rail.

### 5.4 Core (`packages/core`)

Built. Pure functions with fixture-based and property-based tests:

- `resolveBaseline(scope, shaOrder, candidates)` picks the best build of the platform and target
  that can be a baseline (ADR 0056) on the earliest sha that has one (`baselineShaOrder` puts the merge
  base first, then its ancestors).
  The API runs the same rule in SQL. Both are tested against `baselineResolutionCases`.
- `compareSnapshot(input)` yields
  `unchanged | changed | new | removed | unstable | error` and whether an existing approval
  carries forward. `acceptedImageHash(snapshot)` is the image the next build compares the story with.
- `diffImages(a, b, options)` wraps pixelmatch with an anti-aliasing tolerance, returning the
  changed-pixel ratio and the diff bitmap. Images of different sizes are padded onto the larger
  canvas, anchored top left, and the padding counts as changed.
- `buildStatus(snapshots)`, and `tallySnapshots` with `buildStatusFromTally`, fold snapshot
  states into a build status and a check-run conclusion.
- `acceptedImageHash` (rule 5), `libraryStories` and `capturedStories` (the library page).

## 6. Data model (D1)

The schema is `apps/api/src/db/schema.ts`, which exports the tables in `apps/api/src/db/schema/`,
and its migrations are in `apps/api/migrations/`. The
main columns are listed here; the schema file is authoritative.

```
orgs             id, github_org (login of an org or a personal account), installation_id,
                 github_account_id (unique; ADR 0050), created_at
projects         id, org_id, repo (owner/name), name, default_branch, max_diff_pixels,
                 pr_comments, created_at, deleted_at
project_tokens   id, project_id, name, token_hash, hint, created_by, created_at, last_used_at,
                 revoked_at
builds           id, project_id, number, sha, branch, pr_number, merge_base_sha,
                 baseline_build_id, trigger (pr|main), platform, target, device, runtime, ci_url,
                 cli_version, status, check_run_id, check_due_at, review_version,
                 per-state counts,
                 quarantined_count, partial,
                 first_build, stories_hash, created_at, completed_at, abandoned_at
snapshots        id, build_id, project_id, story_id, variant, title, name, image_hash, width, height,
                 baseline_hash, diff_hash, diff_ratio, diff_pixels, diff_threshold,
                 diff_include_anti_aliasing, ignored_regions, skip_reason, state
                 (unchanged|changed|new|removed|unstable|error|skipped), review (pending|approved|denied),
                 reviewed_by, reviewed_at, blank, error
approvals        id, project_id, story_id, variant, from_hash, to_hash, approved_by, approved_at
                 (unique per project, story, variant and hash pair; ADR 0013)
images           hash, size_bytes, width, height, created_at, last_referenced_at
project_images   project_id, hash, created_at, thumbnail_hash
                 (who uploaded what, ADR 0014, and its thumbnail, ADR 0068)
users            id, github_id, login, avatar_url, created_at, last_login_at
sessions         id_hash, user_id, created_at, expires_at   (SHA-256 of the session id; ADR 0015)
org_memberships  user_id, org_id, member, checked_at  (membership cache, a yes for an hour, a no for a minute; ADR 0053)

Added for the features of ADR 0050:
comments             on a snapshot, in threads
project_webhooks     where a project's events are sent (Slack or signed JSON)
notifications        project_id, subject, channel, state, event, rev, due_at, leased_until, attempts
                     (what each channel was last told, and what is due; ADR 0063)
quarantined_stories  project_id, platform, story_id, variant, reason
project_files        project_id, hash, size_bytes  (who uploaded which Storybook file, thumbnail or document)
storybooks           a published Storybook of one commit
```

Every project-owned table hangs off `org_id` through `projects`, and every query on one is
scoped by it (ADR 0007). That is what makes a second org a configuration change later. The
exceptions are deliberate:

- `images` is shared by every project so bytes are stored once, and access to it goes through
  `project_images` (ADR 0014).
- `users` and `sessions` belong to a GitHub user, not an org.
- `org_memberships` is a cache keyed by user and org.

Writes that change a build's state are single guarded D1 batches (ADR 0013).

### Baseline and approval rules

These are ADR 0004, with rule 5 amended by ADR 0030, rule 2 by ADR 0055, and most of them by ADR 0056;
core implements them, and the API applies them when results are submitted and when a reviewer decides.

1. A build's baseline is the best build on its merge-base commit, else on the nearest first-parent
   ancestor with one, else the latest of the same pull request or branch. A build can serve when
   something in it is accepted; it need not be signed off. Baselines are per platform and target. The
   first whole build of the default branch has none, and its new stories are accepted as it is stored.
2. A snapshot is `unchanged` when hashes match, or when the size is the same and at most
   `maxDiffPixels` pixels differ, `new` when the baseline lacks the story, `skipped` when the run left
   it out on purpose, and `removed` when the baseline has a story the build lacks for no stated reason.
   Removed stories need a review only when more than 5, and more than half, are gone.
3. Approving a snapshot records `approvals(story, from_hash → to_hash)`. Later builds on any branch
   whose snapshot matches the same pair, or looks the same within the limit of rule 2, are
   auto-approved, so re-pushing a PR does not require re-review. Denying withdraws that approval.
4. A `main` build applies rule 3; anything still `changed` on main is `pending` and surfaces in
   the UI, since it reached main without review.
5. The accepted image for a story in a build is `image_hash` when it is `changed` or `new` and
   approved, none when its removal is approved, else `baseline_hash`. That is what the next build
   compares against. So an `unchanged` story does not drift with the noise of its captures, and an
   `unstable`, `skipped`, denied or undecided one keeps its previous accepted image.
6. A story whose render errors is stored with state `error`, keeps its previous accepted image
   as baseline, and fails the build until a later build captures it.

Baselines are not kept per device, on purpose: a build stores its `device`, but baseline lookup ignores
it, so a device change shows up as changed stories rather than new ones (section 7).

## 7. Determinism on device

Native rendering has more noise than react-native-web. Mitigations, cheapest first:

- Status bar (built): Storybook RN hides it when the on-device UI is off, so captures have none.
  The CLI still applies `simctl status_bar override` (9:41, full battery and signal) for
  projects that show it.
- Spinners (built as reporting): native `ActivityIndicator` cannot be frozen; such stories come
  out `unstable` (16 of 354 in the pilot app) and are reported, not blocking. An unstable capture never
  becomes the baseline, so a regression in such a story surfaces on its next stable capture
  instead of being adopted (section 6, rule 5; ADR 0030). What moved is left out of the diff, so
  a regression in the rest of the story is `changed` at once (ADR 0055).
- Device pinning (built): `platforms.ios.devices` and `platforms.ios.runtime` in the config file name
  the simulator types and the iOS version (ADR 0069), and a build stores its device. A device
  change keeps the baselines and shows the stories that look different (section 6).
- Reduced motion (built): the CLI turns on the device's own setting for the capture and puts it back
  (ADR 0062). **Not built:** rendering Lottie stories with `autoPlay` off under targus.
- Date (**not built**): `MockDate` locked the same way the pilot app's web preview does.
- Network: stories must not depend on live network. The pilot app's stories already use mock factories.
  This is the consumer's responsibility.
- Double-capture stability check (built, section 5.1): turns flaky stories into an explicit
  `unstable` state instead of noisy diffs.
- Diff limit (built): anti-aliasing tolerant pixelmatch, changed above 20 differing pixels or
  when the size changed (ADR 0055). The server's `MAX_DIFF_PIXELS`, or the project's own number,
  decides the stored state, and `POST /api/builds` sends it to the CLI, which judges with it
  (ADR 0028). A story sets its colour tolerance with `diffThreshold`.
- Home indicator (built): iOS draws it in a shade that depends on the screen before, so the diff
  leaves it out (ADR 0055).

## 8. Pilot app integration (CircleCI)

**Not built** (the pilot rollout, section 11). Planned job `visual_ios`, run on PRs and on `main`:

1. `checkout`, `js-dependencies`, `setup-env` (reuse existing commands).
2. `npx expo-updates fingerprint:generate --platform ios` → cache key
   `targus-ios-app-v1-{fingerprint}`. The pilot app already uses this fingerprint for OTA work.
3. `restore_cache`. On miss: `eas build --local --platform ios --profile storybook:simulator`
   (a new `eas.json` profile cloned from an existing simulator profile), extract the `.app`, `save_cache`.
4. `EXPO_PUBLIC_STORYBOOK_ENABLED=true EXPO_PUBLIC_TARGUS=true npx expo export:embed --platform ios --dev false --bundle-output … --assets-dest …`,
   then copy `main.jsbundle` and `assets/` into the cached `.app`.
5. Boot a simulator and run `npx targus run --udid … --app … --device-name "iPhone 16"`, with
   `TARGUS_TOKEN` and `TARGUS_API_URL` from a CircleCI context.

Changes in the pilot app:

- the `storybook:simulator` EAS profile;
- `.rnstorybook/index.tsx` passes `enableWebsockets`, `host: 'localhost'` and `port: 7007` when
  `EXPO_PUBLIC_TARGUS` is set;
- the `withTargus` decorator in `.rnstorybook/preview.tsx`.

Once the team trusts it, branch protection adds the `targus/ios` check. What a project
captures, and with which settings, is in `targus.config.ts` at the repo root (ADRs 0038 and 0039);
flags override it.

The `@targus/*` packages are not published yet (engineering-standards.md 6.5), so the pilot app would
consume them from a build of this repository until the first release.

Measured in the capture spike: the pilot app's native index has 354 stories. The capture loop takes about 7
minutes at a median of 1.0 s per story, and the rebundle step about 30 s. With boot, install and
upload, expect roughly 10 minutes per PR after the first cached native build. The native app is
rebuilt only when the fingerprint changes. The bundling step must use the same env as the
native build, or `app.config.ts` resolves differently and the bundle drifts.

## 9. Free-tier budget

| Service | Free allowance | targus usage estimate |
| --- | --- | --- |
| R2 | 10 GB storage, 1M class A, 10M class B ops/month | Baseline 354 images × ~200 KB ≈ 70 MB stored once; typical PR adds a few MB thanks to hashing. Over a hundred full baselines fit. |
| D1 | 500 MB per database (10 GB on the paid plan), 5M row reads/day, 100k row writes/day; queries fail past the limit from Sept 2026 | About 3 writes per story, since D1 counts a snapshot's two index entries too, plus a few per newly uploaded image: ~1,100 for a build of 354 stories, ~3,000 for 1,000 stories, so some 30 builds of 1,000 stories a day. Index every foreign key to keep row reads low. |
| Workers | 100k requests/day | API calls per build ≈ 200; review sessions fetch images through the Worker, which counts, so cap at a few thousand per day. Presigned R2 URLs are the escape hatch if this gets tight. |

A daily job deletes the unchanged stories of builds older than 90 days, the images only they showed,
and old Storybooks, but nothing that is a baseline, accepted, waiting for a review or the newest of its branch
(ADR 0060). R2 deletes are free; each row deleted from D1 counts as written.

Sources: [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/), [D1 free tier limit enforcement changelog](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/), [D1 FAQ](https://developers.cloudflare.com/d1/reference/faq/), third-party summaries at [eastondev](https://eastondev.com/blog/en/posts/dev/20260526-cloudflare-free-limits/) and [HelpPuff](https://github.com/knowtific/helppuff/wiki/Cloudflare-Free-Plan). Numbers should be re-checked against the official pages.

## 10. Testing strategy

Summary only. What runs today, and the guards that run it, are in
[engineering-standards.md](engineering-standards.md#3-testing) section 3; what is planned is in
its section 6.

- `core`: unit tests with fixture images and fixture build graphs, plus `fast-check` property
  tests for the baseline and approval rules, which get the heaviest coverage.
- `cli`: `DeviceDriver` and `StorybookChannel` are ports; core's fakes exercise the capture loop
  without a simulator. A real-simulator test exists but runs only by hand. Running it in CI
  against `examples/basic` is not built.
- `api`: Vitest inside workerd with local D1 and R2; GitHub replaced by a recording stub. Covers
  auth, authorization across orgs, baseline resolution over HTTP, image upload records,
  check-run state transitions, retries and races.
- `web`: component and feature tests with Testing Library and MSW. Playwright drives the review
  flow against the local Worker (`e2e/review.spec.ts`), and `e2e/run.spec.ts` drives the built
  CLI.
- CI for targus itself runs on GitHub Actions' Linux runners. The repository is public, so the
  minutes of GitHub's standard macOS runners are free for the simulator smoke test, which is not built.

## 11. Milestones

**Capture spike. Done 2026-11-04, go.** Results and design changes in
[capture-spike.md](capture-spike.md): 354 stories captured at ~1.0 s median, bundle swap works
with and without `hermesc`, channel driving confirmed, error reporting needs the targus decorator.

**Walking skeleton with guards. Done 2026-11-04, except the GitHub-side guards.** Done:
`yarn check` and `yarn e2e` green, core domain rules with property tests, `targus capture` and
`targus compare` ported from the capture spike (354 stories in 345 s), the `withTargus`
error-reporting decorator, and ADR 0010 on package builds. Not done: branch protection, a
changeset check, the capture e2e workflow, nightly jobs and a release workflow
(engineering-standards.md sections 6.2 to 6.8). The migration drift test landed with the service.

Original scope: the monorepo scaffold with every guard from
[engineering-standards.md](engineering-standards.md) live before any feature code: `yarn check`,
dependency-cruiser rules, coverage thresholds, branch protection, CODEOWNERS, AGENTS.md, PR
template, Changesets, one trivial test per package, and the e2e harness running an empty flow.
Then `packages/core` and `packages/cli` with `capture` and `compare` producing a local HTML
report. Already useful without a backend.

**Service. Built 2026-11-04, deployed 2026-11-05.** `apps/api` has:

- the admin, builds, images and results routes over D1 and R2, with project-token auth;
- server-side classification with `compareSnapshot` (ADR 0016);
- check runs through a GitHub App client (a no-op until the secrets exist);
- a migration drift test and full-flow tests (`apps/api/src/flows/`).

`targus run` opens a build, diffs against baselines locally, uploads images and submits
results; an e2e runs the built CLI against the local Worker. It is deployed to
<https://targus.targus-api.workers.dev> (D1 `targus`, R2 `targus-images`). The GitHub App
`targus-review` is registered with its secrets set; it still has to be installed on the
pilot team's org (the pilot rollout, below).

Since then: atomic results and review writes (ADR 0013), image access by upload record
(ADR 0014), and refusing shallow clones in `targus run`.

Original scope: `apps/api` with builds, images, baseline resolution, project tokens, D1
migrations, Wrangler deploy. `targus run` end to end with the check run created.

**Review app. Built 2026-11-04, deployed 2026-11-05.** Built:

- GitHub login through the App's OAuth flow, with signed cookie sessions and org-membership
  authorization (ADR 0011), extended to personal accounts (ADR 0012);
- in `apps/web`: the projects and builds lists, the build page with filters and approve-all,
  the snapshot viewer (side-by-side, diff, slider, toggle; `j`/`k`/`a`/`d`) and the library
  page;
- approve and deny record or withdraw carry-forward approvals and update the check run.

`e2e/review.spec.ts` drives the whole flow in Chromium against the local Worker, with a
stubbed GitHub (`e2e/support/github-stub.ts`). GitHub login is configured against the
`targus-review` App. Remaining: installing the App on the pilot team's org (the pilot rollout, below).

Original scope: GitHub login, build list, snapshot viewer, approve/deny, approve-all, check-run
updates.

**Pilot rollout. Not started.** CircleCI job, EAS profile, decorators and config
(section 8). It needs published packages or another way for the pilot app to install the CLI, and the
App installed on the pilot team's org. Run it informational for a week, then make the check required.
Before the pilot, the proof of concept on a personal-account repository (ADR 0012) exercises the
same path.

**v1.1 candidates.** GitHub Action wrapper and CircleCI orb, the `installation.created` webhook
for self-serve org onboarding, Android via `AdbDriver`, variants (font scale, dark mode),
Slack summary, and review by repository permission for personal accounts (ADR 0012).

## 12. Open assumptions

- Name `targus` and package scope `@targus/*`.
- Simulator target iPhone 16 on the iOS runtime that ships with the Xcode on the pilot app's CircleCI
  image.
- Default diff limit 20 differing pixels with anti-aliasing tolerance (ADR 0055).
- Project tokens are created by a maintainer with the admin token through
  `POST /api/admin/projects` (`apps/api/README.md`), not via a UI and not by a CLI command. Only
  the token's hash is stored.
- Capture resolution is device pixels (3x). Images are stored as-is; the web app scales for
  display.
- Decided (ADR 0004, rule 6), no longer an assumption: a story that errors during render fails
  the build with the error text attached, rather than producing a snapshot.
