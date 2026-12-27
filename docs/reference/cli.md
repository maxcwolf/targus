# CLI reference

The `targus` binary (`@targus/cli`) captures Storybook stories, on-device in an iOS simulator or an
Android emulator ([beta](../guide/android.md)), or from a built web Storybook in headless Chromium ([web guide](../guide/web.md)), diffs them
against the accepted baselines on the machine it runs on, and publishes the build to the targus
service for review. A [`targus.config.json`](config-file.md) can name the platforms a project
captures.

> [!NOTE]
> The `--help` blocks on this page are generated from the CLI itself (`yarn docs:cli`), and
> `yarn check` fails when they are out of date. The text around them is written by hand.

<!-- cli-help: -->
```text
Usage: targus [options] [command]

Visual review for React Native on-device Storybook.

Options:
  -v, --version      output the version number
  -h, --help         display help for command

Commands:
  init [options]     Set up this app for targus: shows what it will change, and
                     asks first.
  doctor [options]   Check everything a build needs, with one fix for each
                     problem.
  capture [options]  Capture every story to a directory with a manifest.json
                     (works offline).
  compare [options]  Diff a capture against a baseline capture and write an HTML
                     report.
  run [options]      Capture, diff against the baselines and publish a build
                     (what CI calls).
  skip [options]     Let the checks of a commit pass without a capture, when no
                     story can change.
  publish [options]  Publish the built web Storybook of a commit, to open it
                     beside the captures.
  help [command]     display help for command
```
<!-- /cli-help -->

## `targus init`

Sets an app up: run it in the app's own folder. The [quickstart](../guide/quickstart.md) shows what
it writes.

<!-- cli-help: init -->
```text
Usage: targus init [options]

Set up this app for targus: shows what it will change, and asks first.

Options:
  -y, --yes   make the changes without asking
  -h, --help  display help for command
```
<!-- /cli-help -->

It shows every change and asks first. Without a terminal to ask on it changes nothing and exits 1,
unless `--yes`. It never replaces a file that exists, and changes a file of yours only to add what is
missing. With CircleCI or another CI service it links to the recipe instead of writing a workflow.
It sets up iOS and the web. When the config that is there names Android and not iOS, it leaves out what is
for iOS and links to [Capture on Android](../guide/android.md), whose steps are done by hand.

## `targus doctor`

Checks everything a build needs and changes nothing. It exits 1 when there is a problem. A warning is
something it cannot tell or that may be meant so: it exits 0, but does not say `Ready`.

<!-- cli-help: doctor -->
```text
Usage: targus doctor [options]

Check everything a build needs, with one fix for each problem.

Options:
  --api-url <url>    targus API base URL (default: env TARGUS_API_URL, else
                     http://localhost:8787)
  --platform <list>  ios, android (beta) or web, or several as ios,web (default:
                     the config, else ios)
  --config <path>    project config file (default: targus.config.ts or .json, if
                     present)
  -h, --help         display help for command
```
<!-- /cli-help -->

It checks the platforms that `--platform` or the config names, else the Storybooks it finds:

- the config file can be read;
- iOS: Storybook 10 and `@targus/react-native` are installed, the decorator and capture mode are in
  place, the app opens Storybook when it starts and calls targus on this Mac, Xcode is there and a
  simulator for each device that launches the app, the app is built with Storybook in it and is not
  older than the source, and port 7007 is free;
- Android (beta): the packages, the decorator, what opens Storybook, its address and the port as for iOS,
  the channel does not depend on `isTargus()` alone, an emulator runs, and the APK is a release build that
  can connect and is not older than the source;
- web: the Storybook is built and not older than the source, and Chromium starts;
- publishing: git has a commit and the full history, the server answers and knows the token, and the
  project's default branch exists and is the one `.github/workflows/targus.yml` runs on. A token of
  another repository's project is a warning.

## `targus capture`

Captures every story to a directory: one `<storyId>.png` per story plus `manifest.json`. Works
offline: nothing is uploaded and no token is needed.

```sh
targus capture --device "iPhone 16" --app build/Storybook.app --out visual/current
```

`--out` is required, and so are `--app` and `--device`, or `--udid` for a simulator of your own, unless
the [config file](config-file.md) has them. With several devices in the config it captures each into a
directory of its own in `--out`, such as `visual/current/ios-ipad`; `--device` picks one. An earlier
capture in `--out` is replaced.

<!-- cli-help: capture -->
```text
Usage: targus capture [options]

Capture every story to a directory with a manifest.json (works offline).

Options:
  --out <dir>             output directory
  --platform <list>       ios, android (beta) or web, or several as ios,web
                          (default: the config, else ios)
  --config <path>         project config file (default: targus.config.ts or
                          .json, if present)
  --app <path>            the built app: a simulator .app for ios, an .apk for
                          android
  --device <name>         ios: simulator type, such as 'iPhone 16', or the
                          target or name of one of the devices in the config;
                          targus creates the simulator (default: every device in
                          the config). android: AVD name or adb serial of a
                          running emulator (default: the only one)
  --udid <id>             ios: a simulator of your own, instead of --device
  --simulators <n>        ios: how many simulators may run at once, 1 to 8
                          (default: 1)
  --storybook <dir|url>   web: built Storybook directory, or the URL of one
  --viewport <WxH>        web: browser viewport in CSS pixels (default:
                          1200x900)
  --pixel-ratio <n>       web: device pixels per CSS pixel (default: 1)
  --concurrency <n>       web: stories captured at once (default: half the
                          processors, 2 to 8)
  --appearance <mode>     light or dark mode of the device, set before launch
                          (default: light) (choices: "light", "dark")
  --bundle-id <id>        bundle id or Android application id (default: read
                          from the app)
  --port <n>              Storybook channel port the app connects to (default:
                          7007)
  --host <address>        address the channel listens on (default: this machine
                          only)
  --settle <ms>           wait after storyRendered before the first screenshot
                          (default: 300)
  --stability-gap <ms>    gap between the first two stability screenshots
                          (default: 150)
  --render-timeout <ms>   how long to wait for storyRendered (default: 10000)
  --connect-timeout <ms>  how long to wait for the app to connect (default:
                          60000)
  --attempts <n>          stability attempts, settle doubling each time
                          (default: 3)
  --filter <text>         only stories whose id or title contains this text
  --limit <n>             capture at most this many stories
  -h, --help              display help for command
```
<!-- /cli-help -->

With `--device` the CLI finds the simulator it made earlier or creates one, on the newest iOS that has
the type, and shuts it down at the end if it started it
([Several devices](../guide/several-devices.md#the-simulators-targus-creates)). `--udid booted` is the
only simulator that is on.

Before the first story, the CLI boots the simulator (an already booted one is fine), switches off
the simulator services that post system notices such as "Ready for Apple Intelligence", puts the
simulator in light or dark mode (`--appearance`, default `light`), turns on Reduce Motion and a caret
that does not blink, and sets the status bar to 9:41 with full battery and signal. The app is launched
in `en-US` and UTC. When the capture ends, fails or is stopped, the CLI stops the app and puts the
simulator back as it was, off if it was off, except that the notices stay off and the status bar is cleared
of any override. The app stays installed, and a simulator that targus created keeps its settings for the
next run ([The simulators targus creates](../guide/several-devices.md#the-simulators-targus-creates)). Ctrl-C ends with exit code 130 once that is done; a second Ctrl-C does not wait for it.

A simulator that has never booted is booted twice, about 15 to 30 seconds extra once, because its first boot queues that notice before the CLI can stop it. Leave
the simulator shut down before targus runs, so it can tell a first boot.

The appearance is set before the app is installed and launched, so the app starts in that mode
and needs no extra wait. It is pinned on every run because the simulator remembers whatever it
was last set to, from Xcode, a person or an earlier run, and an app whose theme follows the system
would otherwise be captured in that. `manifest.json` records it as `summary.device.appearance`.

On Android the emulator has to run already, and each other appearance and text size is captured in a new
start of the app: see [Capture on Android](../guide/android.md) (beta).

`targus run` publishes a dark capture as the target `dark`, with baselines and a check of its own.

The channel listens on this machine only, on `127.0.0.1` and `::1`; `--host` makes it listen on
another address instead, where anything that can reach that address can connect.

The CLI starts once the app has opened a story by itself. For each story it then selects it over
the Storybook channel, waits until the story reports that it is on screen (at most
`--render-timeout`), waits `--settle` milliseconds, then takes two screenshots `--stability-gap`
apart and a third a little later. When they differ, or a spinner is on screen, it tries
again with the settle time doubled, up to `--attempts` times; a story that never holds still is recorded as `unstable` instead of failing the run, with the places
it moved in, which the diff leaves out. A story can set its own wait or be left out with
[story parameters](story-parameters.md).

A story that is taller than the screen is captured whole, as one tall image, which its line shows as
`4381 pt tall (7 shots)`. The summary names the stories whose picture does not show all of them. See
[Long screens](../guide/prepare-your-app.md#long-screens).

After the screenshots the CLI checks that the app still shows that story. If the app has switched
to another one the image is thrown away and the story selected again, and a story that threw in
the meantime is recorded as an error. A story that ends the app, or stops its JavaScript, is captured once
more in a new app, and is an error if it does so again. The summary lists `identical images`: often two stories that
look the same, sometimes one that shows nothing of its own.

## `targus compare`

Diffs a capture against a baseline capture and writes `report.json`, `report.html` and
`<storyId>.diff.png` files. Informational: it never fails on changes.

```sh
targus compare --current visual/current --baseline visual/baseline --out visual/report
```

<!-- cli-help: compare -->
```text
Usage: targus compare [options]

Diff a capture against a baseline capture and write an HTML report.

Options:
  --current <dir>        capture directory to check
  --baseline <dir>       capture directory to compare against
  --out <dir>            report directory
  --max-diff-pixels <n>  how many pixels may differ in an unchanged story
                         (default: 20)
  -h, --help             display help for command
```
<!-- /cli-help -->

`--max-diff-pixels` (default `20`) is how many pixels may differ in an unchanged story. A capture of
another size is always a change. Only `compare` takes the flag: `targus run` uses the project's
number, which the server sends when it opens the build, and refuses the flag. Each story is compared
the way its capture recorded it ([story parameters](story-parameters.md#how-a-story-is-compared)).

## `targus run`

What CI calls. Captures (or loads a previous capture), opens a build on the targus API, downloads
only the baselines whose hash differs, diffs them locally, uploads the images the server is
missing plus the diff images, and submits every story's result. After that it sends a small version of
each image that has none yet, for the lists of the review pages; the check does not wait for them, and
what goes wrong with them is only a warning. The capture goes to a temporary directory
that is removed once the build is published, unless `--out` names one. When it cannot be
published, the run keeps it and prints the command that publishes it without capturing again.

```sh
# Capture and publish
TARGUS_TOKEN=... targus run --device "iPhone 16" --app build/Storybook.app

# Publish a capture made earlier with `targus capture`
TARGUS_TOKEN=... targus run --from-capture visual/current
```

<!-- cli-help: run -->
```text
Usage: targus run [options]

Capture, diff against the baselines and publish a build (what CI calls).

Options:
  --out <dir>                     where to write the capture (default: a temp
                                  directory)
  --from-capture <dir>            publish a `targus capture` or `--out`
                                  directory, without a simulator
  --device-name <name>            what the build calls the device (default: its
                                  simulator type)
  --target <name>                 keeps the baselines and the check of this
                                  capture apart, e.g. ipad (default: dark for a
                                  dark capture, else none)
  --base-branch <branch>          branch the baselines are on (default: the
                                  project's default branch)
  --branch <name>                 branch (default: from CI env, then git)
  --pr <n>                        pull request number (default: from CI env)
  --sha <sha>                     commit of the build (default: the pull
                                  request, else HEAD)
  --publish-storybook <dir>       also publish this built Storybook, as `targus
                                  publish` does (default: publish.storybook in
                                  the config)
  --only-changed [when]           leave out the stories a change cannot affect;
                                  `always` on the default branch too
  --no-only-changed               capture every story, whatever the project
                                  config says
  --api-url <url>                 targus API base URL (default: env
                                  TARGUS_API_URL, else http://localhost:8787)
  --platform <list>               ios, android (beta) or web, or several as
                                  ios,web (default: the config, else ios)
  --config <path>                 project config file (default: targus.config.ts
                                  or .json, if present)
  --app <path>                    the built app: a simulator .app for ios, an
                                  .apk for android
  --device <name>                 ios: simulator type, such as 'iPhone 16', or
                                  the target or name of one of the devices in
                                  the config; targus creates the simulator
                                  (default: every device in the config).
                                  android: AVD name or adb serial of a running
                                  emulator (default: the only one)
  --udid <id>                     ios: a simulator of your own, instead of
                                  --device
  --simulators <n>                ios: how many simulators may run at once, 1 to
                                  8 (default: 1)
  --storybook <dir|url>           web: built Storybook directory, or the URL of
                                  one
  --viewport <WxH>                web: browser viewport in CSS pixels (default:
                                  1200x900)
  --pixel-ratio <n>               web: device pixels per CSS pixel (default: 1)
  --concurrency <n>               web: stories captured at once (default: half
                                  the processors, 2 to 8)
  --appearance <mode>             light or dark mode of the device, set before
                                  launch (default: light) (choices: "light",
                                  "dark")
  --bundle-id <id>                bundle id or Android application id (default:
                                  read from the app)
  --port <n>                      Storybook channel port the app connects to
                                  (default: 7007)
  --host <address>                address the channel listens on (default: this
                                  machine only)
  --settle <ms>                   wait after storyRendered before the first
                                  screenshot (default: 300)
  --stability-gap <ms>            gap between the first two stability
                                  screenshots (default: 150)
  --render-timeout <ms>           how long to wait for storyRendered (default:
                                  10000)
  --connect-timeout <ms>          how long to wait for the app to connect
                                  (default: 60000)
  --attempts <n>                  stability attempts, settle doubling each time
                                  (default: 3)
  --filter <text>                 only stories whose id or title contains this
                                  text
  --limit <n>                     capture at most this many stories
  --auto-accept-changes [branch]  accept what changed without a review, on every
                                  branch or on one (* matches any text)
  --exit-code-on-changes          exit 1 when a change is not approved (default:
                                  0)
  --exit-zero                     exit 0 once the build is published, even if a
                                  story failed
  --json <file>                   write what came of the run as JSON
  --junit-report <file>           write a JUnit report with a test per story
  -h, --help                      display help for command
```
<!-- /cli-help -->

The build records the appearance its stories were captured in, shown next to the device in the
review UI. With `--from-capture` it is the one in the capture's `manifest.json`, and
`--appearance` is not used. The build has the `target` and `deviceName` that the config gives the capture's
platform, unless a flag names others. `--filter` and `--limit` are refused with `--from-capture`: it
publishes all that was captured.

A **target** keeps the baselines, the library and the check of one capture apart from the platform's
others. A dark capture has the target `dark`, so running once in light and once with
`--appearance dark` gives the commit two checks, `targus/ios` and `targus/ios (dark)`. For a second
device, name it yourself: `--target ipad` reports as `targus/ios (ipad)`. Without a target, a build
from another device is compared with the same baselines. Changing the target starts without
baselines, and branch protection has to name the new check.

With `--filter` or `--limit` the build is partial: the stories left out are `skipped` and keep their
baseline. The run says how many there are, and the check says `partial build`.
Use it to try targus, not for the baseline build.

With `--only-changed` the run captures the stories a change can affect, and the others keep their
image. It needs a small setup in the bundler, and it captures everything when it has nothing to
compare with: see [Capture only what changed](../guide/only-changed.md). The default branch is
captured whole unless the value is `always`. The flag is refused with `--from-capture`, but a capture
that `targus run --only-changed --out <dir>` wrote can be published again with it.

There is no `--max-diff-pixels`: the server owns the number of pixels an unchanged story may differ
by, sends it when the build opens, and refuses results judged with any other one.

The project token is read only from `TARGUS_TOKEN`. There is deliberately no flag, so it never
lands in shell history or CI logs.

### What it prints

The last block says what came of the build, where to look and what to do next:

```text
build: 0193e5a0-7c1e-7b52-9d0e-3f6f0c6f5a11
  unchanged    40
  changed       2
  ...
baseline: build #41 (3f2a9c1)

build #42 (targus/ios): 2 changes to review
review: https://<targus host>/builds/0193e5a0-7c1e-7b52-9d0e-3f6f0c6f5a11
check: targus/ios on 9b1c2de
next: open the review and approve or deny each change; the check passes only then
```

When a changed or failing story is [quarantined](../guide/review.md#flaky-stories), a `quarantined` line
follows the states, and the story is not counted under its state.

The `baseline` line is a warning when the build was not compared with the commit your branch starts
from, which happens when that commit has no finished build. The review then also shows what changed
on the default branch in between. Run targus on every push to the default branch to avoid it.

Outside CI a run also warns, before the capture and again in its last lines, when the app or the
Storybook was built before a source file was changed, and when files are not committed: the build is
published for the commit you are on, and sets the check of that commit. When everything is committed, it
warns when that commit does not look pushed, since GitHub shows a check only on a commit it has.

For scripts, `--json <file>` writes the same as data, and `--junit-report <file>` writes a report
most CI services show as test results, with one test per story:

| Story                                        | In the JUnit report |
| -------------------------------------------- | ------------------- |
| unchanged, or a change that is approved      | passed              |
| a change that waits for a review, or denied  | failure             |
| failed to render                             | error               |
| skipped                                      | skipped             |
| quarantined, in place of a failure or error  | skipped, says why   |

The JSON has a `version` (now `1`), the `cliVersion`, the `exitCode`, the `error` that kept the run or a
platform of it from being published (else `null`) and a list of `builds`, one per platform. Each has its
`id`, `number`, `platform`, `target`, `sha`, `branch`, `prNumber`, `status`,
`pendingCount`, `deniedCount`, `errorCount`, `reviewUrl`, `check`, `baseline`, `counts` per state (with
`quarantined` for the stories that are set aside), `onlyChanged`, and `stories` with the `storyId`, `variant`, `state`, `review`, `diffPixels`, `error` and
`quarantined` of each. `onlyChanged` is `null` without `--only-changed`, else what it compared:
`capturedEverything` with the reason or `null`, `comparedWith`, `changedModules`, and `withoutImage`, the
stories captured only because the build compared with has no accepted image of them. A run that
published nothing writes both files too: `builds` is empty, and the JUnit report has one test, `targus run`, with
the error. After Ctrl-C they list no builds, since the server is not asked any more. A run that cannot write a
report prints a warning; its exit code stays that of the builds.

### Accepting changes without a review

`--auto-accept-changes` approves what the build changed as soon as it is published, signed `targus`.
Give it a branch to do so only there, for example `--auto-accept-changes main` for a team that
reviews its pull requests by other means, or `--auto-accept-changes "renovate/*"`, where `*` stands
for any text. On GitHub Actions and on GitLab a branch counts only as this repository's own: see
[Jobs that handle someone else's code](#jobs-that-handle-someone-elses-code). On other services targus
goes by the name alone, and a fork can call its branch `renovate/x` too: do not give the token to builds
of forks there, which would show it to anybody anyway. Stories that failed to render still fail the
build, and a build that lost most of its stories still waits for a reviewer. It leaves alone the changes
of quarantined stories, and those of stories that `--filter` or `--limit` left out and that still wait.

### Publishing the web Storybook too

With `--publish-storybook <dir>`, or `publish.storybook` in the [config file](config-file.md), a run
also publishes a built web Storybook after its builds, as
[`targus publish`](#targus-publish) does, for the same commit and branch. It does so when a capture has
failed too, since the Storybook is not to blame, but not after Ctrl-C. This is for a job that has
the build at hand. The checks are about the captures, so a Storybook that cannot be published is a
`warning:` line and does not change the exit code.

The directory of `--publish-storybook` has to be there, or the run stops before it captures. The one
in the config may be missing: in a macOS job that only captures, the run says so and goes on. A run
publishes only what one of these two names, never a `storybook-static` it happens to find.

### Several devices

With several [devices in the config](config-file.md#devices) a run captures each, on the iOS version of its
baseline, and publishes it under its own check. `--device` captures one of them, by target or name.
`--simulators <n>` lets up to 8 run at once; the default is 1. When one fails, the others are published,
its check fails and the exit code is that of the failure. See
[Several devices](../guide/several-devices.md).

### Checks before anything slow

Before the git work and before the simulator boots, `targus run` checks what it can in seconds:
the flags and environment, that the simulator type and its iOS version are there, that `--app` is a directory with an `Info.plist`
holding a `CFBundleIdentifier` (unless `--bundle-id` is given), or an APK that may connect to an emulator
that runs, that `--storybook` is a built
Storybook, and the token, by asking the API which project it belongs to. It then prints
`project: <name> (<owner/repo>)`. A token the API
rejects exits `3`; an address that is not a targus API exits `1`. `targus capture` makes no API
call.

After capturing, a capture with no stories exits `1` before a build is opened, since there is nothing
to compare. The error says why: the story index was empty (a broken `stories` glob, or an app built
without Storybook), `--filter` matched nothing, or `parameters.targus.skip` left out every story.

### Branch, pull request and baseline

On a CI service that targus knows, the branch, the pull request, its commit and the job's address (the
build page links to it) come from the service's own variables:

| Service        | Branch | Pull request                        | Commit of the pull request |
| -------------- | ------ | ----------------------------------- | -------------------------- |
| GitHub Actions | yes    | yes                                 | yes                        |
| CircleCI       | yes    | yes                                 | yes                        |
| Bitrise        | yes    | yes                                 | yes                        |
| Buildkite      | yes    | yes                                 | yes                        |
| Codemagic      | yes    | yes                                 | yes                        |
| GitLab CI      | yes    | only one of GitHub (a mirrored repo) | yes                        |
| EAS            | no     | no                                  | only with `--pr`           |

`--branch`, `--pr` and `--sha` override them, and say it on any other service. On EAS the branch and
the pull request have to be passed ([how](../guide/ci-eas.md)). Outside CI the branch and the commit are
git's.

The build and its check are for the pull request's own commit, also when the service checks out a
merge of it, as GitHub Actions does. The checkout has to contain that commit, or the run stops:
otherwise the check would say something about stories the pull request does not have. `--sha`
overrides that too.

The **default branch** is the one in the [project's settings](../guide/project-settings.md#general);
`--base-branch` names another. A build on it without a pull request is a `main` build; everything
else is a `pr` build. CircleCI names any pull request that is open from the branch it builds; on the default
branch targus leaves that number out unless `--pr` gives it. `targus run` fetches it from `origin` and sends the merge base with its first
2,000 first-parent ancestors, so the server can pick the baseline (see
[How baselines work](../guide/review.md#how-baselines-and-approvals-work)).

#### Jobs that handle someone else's code

On GitHub Actions a job may run on the default branch, with its secrets, for code that is not of that
branch. targus counts a build as one of the default branch only when the event is a `push`, a `schedule`
or a `workflow_dispatch` on it, or when `--branch` says so. Without a pull request number, any other build
is on a branch of its own, such as `somebody:main` for the `main` of somebody's fork, or `issue_comment:main`.

On GitLab the same holds for a merge request from a fork, whose pipeline a maintainer can start in your
project: its build is on `somebody/app:main`.

For pull requests from forks, capture in a workflow on `pull_request`, which has no secrets, upload the
capture as an artifact, and publish it from a second workflow on `workflow_run`:

```yaml
on:
  workflow_run:
    workflows: [Capture]
    types: [completed]
# ... check out the default branch with `fetch-depth: 0` and download the artifact to `capture`
- run: npx targus run --from-capture capture --sha "${{ github.event.workflow_run.head_sha }}"
  env: { TARGUS_TOKEN: '${{ secrets.TARGUS_TOKEN }}' }
```

- The branch, the commit and the pull request are those of the first run. GitHub does not name the
  pull request of a fork here, so pass its number with `--pr` if you have it.
- Leave the default branch checked out. The pull request's code, its `targus.config.ts` and its
  dependencies included, must not run where the token is. `--sha` says that this is on purpose:
  without it the run stops, since the checkout does not contain the commit.
- Do not pass a branch name from the event to `--branch`, which is believed: a fork may call its branch
  `main`.

#### History

This needs the full git history. A shallow clone stops before the merge base, so every story
would come out `new` with nothing compared; `targus run` refuses one up front instead:

- GitHub Actions: set `fetch-depth: 0` on `actions/checkout` (its default is `1`).
- CircleCI: the `checkout` step clones the full history already.
- Elsewhere: run `git fetch --unshallow` before `targus run`.

If the fetch of the default branch fails but `origin/<branch>` or a local `<branch>` exists (a laptop
offline, or a checkout without `origin`), `targus run` prints a warning and uses it; if neither exists
it stops.

## `targus skip`

Lets the check of a commit pass without a capture, for a change that cannot affect any story. A
repository that requires `targus/ios` would otherwise wait for it for ever.

```sh
TARGUS_TOKEN=... targus skip
```

<!-- cli-help: skip -->
```text
Usage: targus skip [options]

Let the checks of a commit pass without a capture, when no story can change.

Options:
  --target <name>    the target whose check passes (default: as for `run`)
  --sha <sha>        commit of the check (default: the pull request, else HEAD)
  --api-url <url>    targus API base URL (default: env TARGUS_API_URL, else
                     http://localhost:8787)
  --platform <list>  ios, android (beta) or web, or several as ios,web (default:
                     the config, else ios)
  --config <path>    project config file (default: targus.config.ts or .json, if
                     present)
  -h, --help         display help for command
```
<!-- /cli-help -->

It finds the commit as `targus run` does, and sets the checks the same flags and
[config file](config-file.md) would make `targus run` set: one for each platform and device. No build is made, so
later builds keep the baselines they had. A commit that already has a build keeps its check, so
skipping cannot turn a denied change green. How to use it in a workflow is in the
[CI guide](../guide/ci-github-actions.md#skip-a-change-that-cannot-affect-a-story).

## `targus publish`

Publishes the static web Storybook of a commit. The review UI then opens its stories live, with
their controls, beside the captures of the device. It needs a server with the `publishedStorybook`
[feature](../../apps/api/README.md#feature-flags) on.

```sh
yarn storybook build
TARGUS_TOKEN=... targus publish
```

<!-- cli-help: publish -->
```text
Usage: targus publish [options]

Publish the built web Storybook of a commit, to open it beside the captures.

Options:
  --storybook <dir>  what `storybook build` wrote (default: the one in the
                     config, else ./storybook-static)
  --branch <name>    branch (default: from CI env, then git)
  --pr <n>           pull request number (default: from CI env)
  --sha <sha>        commit of the Storybook (default: the pull request, else
                     HEAD)
  --api-url <url>    targus API base URL (default: env TARGUS_API_URL, else
                     http://localhost:8787)
  --config <path>    project config file (default: targus.config.ts or .json, if
                     present)
  -h, --help         display help for command
```
<!-- /cli-help -->

An app's stories need a web build for this; the guide
[Publish your web Storybook](../guide/published-storybook.md) sets one up. The command captures
nothing and sets no check, so it can run in a Linux job of its own, beside the macOS job that
captures. The two find each other by the commit.

The last line it prints is the address of the Storybook, a page that only members of the project's
org can open:

```text
publishing the Storybook in storybook-static: 84 files, 12 new
storybook: https://<targus host>/projects/<id>/library?view=interactive&branch=main&sha=9b1c2de…
```

- **The directory** is what `storybook build` wrote, with its `index.json` and `iframe.html`: the one
  `--storybook` names, else `publish.storybook` in the [config file](config-file.md), else the
  directory in `platforms.web.storybook`, else `storybook-static`, where `storybook build` writes by
  default. The URL of a running Storybook cannot be published.
- **Every file in it is published**, except source maps (`*.map`), files and directories whose name
  starts with a dot, and links to one of those or out of the directory. Only files the project has
  not sent before are uploaded, so publishing again is quick, and safe to repeat.
- **Limits:** at most 2,000 files, 25 MB each, 150 MB together.
- **The branch, the pull request and the commit** are found
  [as `targus run` finds them](#branch-pull-request-and-baseline). It needs no history, so a shallow
  clone of the pull request's commit, or of a merge of it, will do; with anything else checked out it
  stops, since the Storybook would be another commit's. With `--sha` and `--branch` it needs no
  checkout at all, for a job that only downloads the built Storybook.

## Timeouts and retries

Nothing waits forever, so a hung simulator or a stalled network fails the job with a message
instead of running into the CI runner's own limit:

- Every `xcrun simctl`, `git` and `plutil` call has a timeout: `bootstatus` 5 minutes, an install
  3 minutes, `git fetch` 5 minutes, everything else between 30 seconds and a minute. A call that
  runs over is stopped and the run fails with `error: <command> did not finish within <time> and
was stopped`.
- Every API request is aborted after 60 seconds, body included.
- `--connect-timeout` bounds the wait for the app to connect to the channel, then for its story
  index, then for it to open its first story, then for the app to be in front. Until then the screen
  shows something else, such as the home screen, so an app that stays behind ends the run. A system
  prompt that opens later, such as one for a permission, is not noticed: grant the permission before
  the capture, or do not ask for it in Storybook.
- When a story times out, the app is asked whether its JavaScript still runs. When it does not answer
  within 10 seconds, as in an endless loop, it is started again, and only the story that did it is an error.
- The app is watched for the whole capture. A crash at launch stops the run within about a
  second. A crash in a story does not: the app is started again, and the story is an error if it
  crashes once more. When three stories in a row end the app, the run stops, and the stories
  captured before are discarded: `targus capture` writes no output and `targus run` opens no build,
  since a partial build would show the rest as removed.
- On the web, every story has its own page and its own limit: a story that does not render, or an
  image that does not arrive, within `--render-timeout` is an error, and the run goes on. A story
  that takes long is named every 15 seconds. The run stops when the browser crashes, or when the
  Storybook's preview does not start for the first three stories.
- Six images are uploaded or downloaded at a time. A long upload says how far it is every 10 seconds.
- Opening the build, uploads, image downloads, the results submission and publishing a Storybook are
  retried up to four times, 0.5 s, 1 s and 2 s apart, on network errors, timeouts, 429 and 5xx, never on other
  4xx. Each retry prints a `warning:` line. Retries are safe: uploads are content-addressed, the
  server stores a build's results only once, and a retry of opening a build gets the build the
  first attempt opened.

## Environment

| Variable            | Used by         | Meaning                                                      |
| ------------------- | --------------- | ------------------------------------------------------------ |
| `TARGUS_TOKEN`      | `run`, `skip` and `publish` | project token (required)                         |
| `TARGUS_API_URL`    | `run`, `skip` and `publish` | API base URL, default `http://localhost:8787`               |
| `TARGUS_ALLOW_HTTP` | `run`, `skip` and `publish` | `1` or `true` allows an `http://` API that is on another machine |
| `ANDROID_HOME`      | Android captures | the Android SDK, when `adb` is not on the `PATH` and the SDK not in its usual folder |
| `ANDROID_SERIAL`    | Android captures | the emulator, when neither `--device` nor the config names one |
| CI variables        | `run`, `skip` and `publish` | branch, pull request and commit, see above                  |
| `TARGUS_DEBUG`      | every command   | `1` or `true` adds stack traces to errors                    |

The environment is read only when one of these three starts, so `--help` and `--version` work with
nothing set. The variables and `--api-url` are checked before git, the simulator or the API is
touched, so a typo costs a second, not a capture. An empty `TARGUS_TOKEN` counts as missing.

The API URL (`--api-url`, else `TARGUS_API_URL`, else `http://localhost:8787`) must be an `https://`
URL with no user name or password and no `?query` or `#fragment`. Every request carries the token,
so `http://` is accepted only for this machine, unless `TARGUS_ALLOW_HTTP=1` says that the network in
between is yours. A redirect is an error that names the address to use instead.
Trailing slashes are dropped. A path prefix is kept for an API behind a proxy:
`https://example.com/targus` sends `https://example.com/targus/api/builds`. A URL ending in `/api`
is rejected, since targus adds `/api` itself. `--api-url` wins over `TARGUS_API_URL`.

## Errors

A failed command prints a few plain lines on stderr: what failed and, where the cause is known,
what to do about it:

```text
error: POST /api/builds: cannot reach http://localhost:8787
  connection refused: 127.0.0.1:8787
  check the API URL (TARGUS_API_URL or --api-url) and that the targus API is reachable
```

[Troubleshooting](../guide/troubleshooting.md) lists the messages by what you see. Anything
unexpected is reported as `error: unexpected error: <message>`, which is probably a bug in
targus. Set `TARGUS_DEBUG=1` to append the stack of the error and of every cause.

## Exit codes

| Code | Meaning                                                                                                                                             |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | the command completed. For `run` that includes builds with changes to review: the `targus/ios` check is what gates the merge, not the CI step         |
| `1`  | the command failed: invalid arguments or environment, capture failure, API or network error. For `run` also: a story failed to render, though the build is published |
| `2`  | the command is not implemented                                                                                                                      |
| `3`  | the API rejected the project token (`TARGUS_TOKEN` missing, wrong, or not allowed)                                                                  |
| `130`, `143` | the capture was stopped by Ctrl-C or by `SIGTERM`, such as a cancelled CI job. Nothing more is published                                                             |

Two flags of `targus run` change that once the build is published: `--exit-code-on-changes` exits `1`
while a change is not approved, for a project without the GitHub App, and `--exit-zero` always exits
`0`. The run prints why it exits `1`. A run that could not publish fails with either flag.

`--help` and `--version` exit `0`.
