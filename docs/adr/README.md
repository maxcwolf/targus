# Architecture Decision Records

Each ADR is a short Markdown file named `NNNN-title.md` that records one significant decision with its context, the choice made, its consequences and the alternatives considered, following [0000-template.md](0000-template.md).

Statuses:

- **proposed**: written, not yet agreed.
- **accepted**: the decision holds as written.
- **accepted, amended by NNNN**: the decision holds, but a later ADR replaces named parts of
  it. The amended ADR keeps its original text and lists the replaced parts under "Amended by".
- **superseded by NNNN**: the decision no longer holds; read the later ADR instead.

When a later ADR overtakes an earlier one, update the earlier ADR's status and this table in
the same change.

| ADR | Title | Status |
| --- | --- | --- |
| [0001](0001-hosted-service-with-chromatic-like-review.md) | Hosted service with a Chromatic-like review UI | accepted |
| [0002](0002-cloudflare-free-tier-hosting.md) | Cloudflare free tier hosting: Workers, R2 and D1 | accepted, amended 2026-11-06 |
| [0003](0003-diff-on-ci-runner-not-server.md) | Pixel diffing on the CI runner, not the server | accepted, amended by [0014](0014-upload-record-grants-image-access.md), [0016](0016-cli-measures-server-classifies.md) and [0055](0055-a-few-pixels-not-a-share-of-the-image.md) |
| [0004](0004-baseline-and-approval-rules.md) | Baseline and approval rules | accepted, amended by [0030](0030-an-unstable-capture-never-becomes-the-baseline.md), [0055](0055-a-few-pixels-not-a-share-of-the-image.md) and [0056](0056-baselines-are-decided-story-by-story.md) |
| [0005](0005-cached-native-build-with-js-rebundle.md) | Cached native build with a per-run JS rebundle | accepted, amended 2026-11-06 |
| [0006](0006-ios-only-full-screen-capture-for-v1.md) | iOS only, full-screen capture for v1 | accepted, amended 2026-11-06 and by [0036](0036-builds-belong-to-a-platform.md), [0071](0071-a-tall-story-is-laid-out-on-a-taller-surface.md) and [0072](0072-android-over-adb-one-session-per-setting.md) |
| [0007](0007-org-scoped-tenancy.md) | Org-scoped tenancy from day one | accepted, amended by [0011](0011-github-login-sessions-and-org-authorization.md), [0012](0012-personal-accounts-as-single-member-orgs.md), [0014](0014-upload-record-grants-image-access.md) and [0053](0053-access-follows-the-github-account.md) |
| [0008](0008-storybook-websocket-channel-for-story-selection.md) | Storybook websocket channel for story selection | accepted, amended by [0022](0022-story-parameters-reported-by-the-decorator.md) and [0057](0057-an-image-is-saved-only-under-the-story-on-screen.md) |
| [0009](0009-every-standard-has-a-guard.md) | Every standard has a guard | accepted, amended 2026-11-06 |
| [0010](0010-package-builds-and-development-condition.md) | Package builds and the development condition | accepted, amended by [0025](0025-browser-entry-for-core.md) |
| [0011](0011-github-login-sessions-and-org-authorization.md) | GitHub login with cookie sessions and org-membership authorization | accepted, amended by [0015](0015-same-origin-session-writes-and-hashed-session-ids.md), PR #10, PR #24 and [0053](0053-access-follows-the-github-account.md) |
| [0012](0012-personal-accounts-as-single-member-orgs.md) | Personal accounts as single-member orgs | accepted, amended by [0024](0024-personal-account-owner-by-github-account-id.md) |
| [0013](0013-guarded-single-batch-build-writes.md) | Guarded single-batch writes for build results and reviews | accepted, amended by [0026](0026-review-approvals-and-check-runs-follow-the-review-version.md), [0031](0031-replayable-results-submission.md) and [0060](0060-what-a-build-costs-and-how-long-it-is-kept.md) |
| [0014](0014-upload-record-grants-image-access.md) | An upload record, not a hash, grants a project access to an image | accepted, amended by PR #10 and PR #24 |
| [0015](0015-same-origin-session-writes-and-hashed-session-ids.md) | Same-origin checks on session writes, and hashed session ids | accepted, amended by [0052](0052-published-storybooks-run-in-a-sandbox.md) and [0053](0053-access-follows-the-github-account.md) |
| [0016](0016-cli-measures-server-classifies.md) | The CLI measures the diff, the server classifies the story | accepted, amended by [0028](0028-server-owns-the-diff-threshold.md), [0032](0032-results-name-the-baseline-they-were-diffed-against.md) and [0055](0055-a-few-pixels-not-a-share-of-the-image.md) |
| [0017](0017-relative-imports-name-the-typescript-file.md) | Relative imports name the TypeScript file | accepted, amended by [0034](0034-published-declarations-name-the-js-file.md) |
| [0018](0018-squash-merges-only.md) | Squash merges only, so every commit on main is a Conventional Commit | accepted |
| [0019](0019-web-features-meet-through-their-index.md) | Web features meet only through their index.ts | accepted |
| [0020](0020-one-structured-log-line-per-request.md) | One structured log line per request, with a request id and no secrets | accepted |
| [0021](0021-stop-the-capture-when-the-app-dies.md) | Stop the capture as soon as the app dies | accepted, amended by [0062](0062-a-device-capture-holds-the-simulator-still.md), [0065](0065-a-capture-proves-what-it-shows.md) and [0069](0069-several-devices-share-one-run-and-one-port.md) |
| [0022](0022-story-parameters-reported-by-the-decorator.md) | The decorator reports `parameters.targus` over the channel | accepted, amended 2026-11-06, 2026-11-07 and by [0056](0056-baselines-are-decided-story-by-story.md), [0057](0057-an-image-is-saved-only-under-the-story-on-screen.md) and [0071](0071-a-tall-story-is-laid-out-on-a-taller-surface.md) |
| [0023](0023-api-built-from-plain-dependencies.md) | The API is built from plain dependencies behind a thin Worker entry | accepted |
| [0024](0024-personal-account-owner-by-github-account-id.md) | The owner of a personal account is recognised by GitHub account id | accepted, amended by [0050](0050-one-data-model-for-the-first-release.md) and [0053](0053-access-follows-the-github-account.md) |
| [0025](0025-browser-entry-for-core.md) | A browser entry for core, so the web dev server loads no Node-only code | accepted |
| [0026](0026-review-approvals-and-check-runs-follow-the-review-version.md) | Approvals commit with the review, and check runs follow the review version | accepted, amended by [0059](0059-a-review-reaches-later-builds-and-its-check-is-owed.md) |
| [0027](0027-idempotency-key-for-opening-a-build.md) | An idempotency key makes opening a build safe to retry | accepted, amended by [0050](0050-one-data-model-for-the-first-release.md) |
| [0028](0028-server-owns-the-diff-threshold.md) | The server owns the diff threshold | accepted, amended by [0055](0055-a-few-pixels-not-a-share-of-the-image.md) |
| [0029](0029-user-docs-in-the-repo-with-generated-cli-help.md) | User documentation lives in the repo, and the CLI help in it is generated | accepted, amended 2026-11-07 |
| [0030](0030-an-unstable-capture-never-becomes-the-baseline.md) | An unstable capture never becomes the baseline | accepted, amended by [0055](0055-a-few-pixels-not-a-share-of-the-image.md) and [0056](0056-baselines-are-decided-story-by-story.md) |
| [0031](0031-replayable-results-submission.md) | A digest of the request makes submitting results safe to replay | accepted, amended 2026-11-07 |
| [0032](0032-results-name-the-baseline-they-were-diffed-against.md) | Results name the baseline they were diffed against | accepted |
| [0033](0033-the-cli-silences-system-notices-before-capture.md) | The CLI silences system notices before capture | accepted, amended by [0062](0062-a-device-capture-holds-the-simulator-still.md) |
| [0034](0034-published-declarations-name-the-js-file.md) | Published declaration files name the `.js` file | accepted |
| [0035](0035-the-cli-pins-the-simulator-appearance.md) | The CLI pins the simulator appearance | accepted, amended by [0056](0056-baselines-are-decided-story-by-story.md), [0062](0062-a-device-capture-holds-the-simulator-still.md) and [0072](0072-android-over-adb-one-session-per-setting.md) |
| [0036](0036-builds-belong-to-a-platform.md) | Builds belong to a platform | accepted, amended by [0056](0056-baselines-are-decided-story-by-story.md) |
| [0037](0037-web-capture-with-playwright-on-the-runner.md) | Web capture with Playwright on the runner | accepted, amended by [0054](0054-each-web-story-has-a-page-of-its-own.md) and [0055](0055-a-few-pixels-not-a-share-of-the-image.md) |
| [0038](0038-a-config-file-chooses-the-platforms.md) | A config file chooses the platforms a run captures | accepted, amended by [0039](0039-a-typed-typescript-config-file.md) and [0069](0069-several-devices-share-one-run-and-one-port.md) |
| [0039](0039-a-typed-typescript-config-file.md) | A typed TypeScript config file | accepted |
| [0040](0040-the-build-check-is-a-commit-status.md) | The build's check is a commit status | accepted |
| [0041](0041-the-image-store-is-chosen-by-config.md) | The image store is chosen by config | accepted |
| [0042](0042-content-sizes-on-a-device.md) | A device captures a story at the content sizes it lists | accepted, amended by [0062](0062-a-device-capture-holds-the-simulator-still.md), [0065](0065-a-capture-proves-what-it-shows.md) and [0072](0072-android-over-adb-one-session-per-setting.md) |
| [0043](0043-api-repository-ports.md) | The API's repository interfaces live in a ports directory | accepted |
| [0044](0044-postgres-beside-d1.md) | Postgres is a second storage implementation, beside D1 | accepted |
| [0045](0045-postgres-tests-on-pglite-in-node.md) | The Postgres repositories are tested in Node, on PGlite by default | accepted |
| [0046](0046-the-newest-build-sets-the-check.md) | Only the newest build of a commit sets its check | accepted, amended by [0056](0056-baselines-are-decided-story-by-story.md), [0059](0059-a-review-reaches-later-builds-and-its-check-is-owed.md) and [0060](0060-what-a-build-costs-and-how-long-it-is-kept.md) |
| [0047](0047-play-functions-on-a-device.md) | Play functions on a device go through the story's own handlers | accepted, amended by [0057](0057-an-image-is-saved-only-under-the-story-on-screen.md) |
| [0048](0048-feature-flags.md) | Unfinished features ship behind a flag | accepted |
| [0049](0049-members-create-projects-through-the-installation.md) | Members create projects through the App installation | accepted, amended by [0053](0053-access-follows-the-github-account.md) |
| [0050](0050-one-data-model-for-the-first-release.md) | One data model for the first release's features | accepted, amended by [0056](0056-baselines-are-decided-story-by-story.md) and [0063](0063-what-each-channel-was-last-told.md) |
| [0051](0051-one-token-file-and-shared-primitives.md) | One token file, a stylesheet per component, and shared primitives | accepted |
| [0052](0052-published-storybooks-run-in-a-sandbox.md) | Published Storybooks run in a sandbox, behind a signed link | accepted |
| [0053](0053-access-follows-the-github-account.md) | Access follows the GitHub account and the repository | accepted |
| [0054](0054-each-web-story-has-a-page-of-its-own.md) | Each web story has a page of its own, and the capture shows all it drew | accepted |
| [0055](0055-a-few-pixels-not-a-share-of-the-image.md) | An unchanged story may differ by a few pixels, not by a share of the image | accepted |
| [0056](0056-baselines-are-decided-story-by-story.md) | Baselines are decided story by story | accepted, amended by [0059](0059-a-review-reaches-later-builds-and-its-check-is-owed.md) and [0061](0061-a-quarantined-story-does-not-hold-the-check-back.md) |
| [0057](0057-an-image-is-saved-only-under-the-story-on-screen.md) | An image is saved only under the story that is on screen | accepted, amended by [0065](0065-a-capture-proves-what-it-shows.md) |
| [0058](0058-how-a-run-ends.md) | How a run ends, and which commit it is for | accepted, amended by [0061](0061-a-quarantined-story-does-not-hold-the-check-back.md) and [0066](0066-a-main-build-needs-proof.md) |
| [0059](0059-a-review-reaches-later-builds-and-its-check-is-owed.md) | A review reaches later builds, can be undone, and its check is owed until sent | accepted, amended by [0060](0060-what-a-build-costs-and-how-long-it-is-kept.md) |
| [0060](0060-what-a-build-costs-and-how-long-it-is-kept.md) | What a build costs, and how long it is kept | accepted, amended by [0063](0063-what-each-channel-was-last-told.md) and [0068](0068-lists-show-thumbnails-the-cli-made.md) |
| [0061](0061-a-quarantined-story-does-not-hold-the-check-back.md) | A quarantined story does not hold the check back | accepted |
| [0062](0062-a-device-capture-holds-the-simulator-still.md) | A device capture holds the simulator still, varies it, and puts it back | accepted, amended by [0065](0065-a-capture-proves-what-it-shows.md) and [0071](0071-a-tall-story-is-laid-out-on-a-taller-surface.md) |
| [0063](0063-what-each-channel-was-last-told.md) | Notifications remember what each channel was last told | accepted |
| [0064](0064-the-bundler-says-what-changed.md) | The bundler says what changed, and only that is captured | accepted |
| [0065](0065-a-capture-proves-what-it-shows.md) | A device capture proves what it shows, and one story does not end it | accepted |
| [0066](0066-a-main-build-needs-proof.md) | A build is one of the default branch only when the CI event proves it | accepted |
| [0067](0067-what-storybook-knows-of-a-story.md) | What Storybook knows of a story comes with its capture | accepted |
| [0068](0068-lists-show-thumbnails-the-cli-made.md) | Lists show thumbnails that the CLI made | accepted |
| [0069](0069-several-devices-share-one-run-and-one-port.md) | Several devices share one run and one port | accepted |
| [0070](0070-init-sets-an-app-up-and-doctor-checks-it.md) | `targus init` sets an app up, and `targus doctor` checks it | accepted |
| [0071](0071-a-tall-story-is-laid-out-on-a-taller-surface.md) | A tall story is laid out on a taller surface | accepted |
| [0072](0072-android-over-adb-one-session-per-setting.md) | Android is captured over `adb`, one app session per system setting | accepted |
| [0073](0073-the-packages-are-released-together-by-a-maintainer.md) | The packages are released together, by a maintainer, with Yarn | accepted |
