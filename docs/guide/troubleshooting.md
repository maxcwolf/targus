# Troubleshooting

Find the message you see, then the fix. Every targus error starts with `error:`, and most come
with a second, indented line saying what to do. For the full stack of any error, run the command
again with `TARGUS_DEBUG=1`.

Exit codes: `1` is any failure, `3` means the API rejected the project token. A run with changes
waiting for review exits `0`: the `targus/ios` check gates the merge, not the CI step.

```text
exit code 1: 2 snapshots failed to render (--exit-zero ignores that)
```

The build is published, and the stories that failed are listed above with what they threw. Fix them,
or [skip them](#a-story-is-unstable-error-or-skipped).

## Start here

`npx @targus/cli doctor` checks everything a build needs and names one fix for each problem it finds. If it
says `Ready`, or its fix does not help, look for the message below.

## The app never connects

```text
error: the app did not connect within 60s on port 7007: check that it opens Storybook with enableWebsockets on and uses this port (`targus doctor` checks the setup), or raise --connect-timeout
```

The app launched but never opened the Storybook channel. In order of likelihood:

1. **The bundle was built without the variable that switches Storybook on**, such as
   `EXPO_PUBLIC_STORYBOOK_ENABLED=true`, or the one that your capture mode reads if it does not use
   `isTargus()`. Rebuild or re-bundle with it set; see
   [Build the simulator app](prepare-your-app.md#5-build-the-simulator-app).
2. **`enableWebsockets` is not on** in `.rnstorybook/index.tsx`, or the app was bundled before it was;
   see [Switch Storybook into capture mode](prepare-your-app.md#3-switch-storybook-into-capture-mode).
3. **The app opens on its own first screen**, with Storybook behind a button or as a route. It has to
   [open Storybook when it starts](prepare-your-app.md#open-storybook-when-the-app-starts).
4. **The app calls another address.** `metro.config.js` or the entry file sets a host or a port for
   Storybook's channel: [keep the channel on this Mac](prepare-your-app.md#keep-the-channel-on-this-mac),
   or pass the same port with `--port`.
5. **A cold simulator is slow.** A fresh CI simulator can take longer than a minute to launch the
   app: pass `--connect-timeout 120000`.

```text
error: the app connected but sent no story index within 60s: check that it boots into on-device Storybook and that nothing else uses this port
```

Something connected to the channel but never answered with a list of stories. Check that the app
boots into on-device Storybook, and that no other Storybook app or tool is using the port.

```text
error: the app connected but opened no story within 60s: Storybook loads every story file first, so look for one that throws, or raise --connect-timeout
```

Storybook opens its first story once every story file has loaded. One file that throws while it
loads stops that, and the app shows a spinner for ever: open the app by hand and look at its log.

```text
warning: a second app connected to port 7007; it is ignored while the first one is connected
```

Two apps with Storybook run on the simulator that is being captured. The capture goes on with the
first one.

```text
ignored an app on another simulator (<udid>)
```

An app with Storybook is running on a simulator that this run does not capture. It is turned away and
does no harm.

```text
ignored a program on port 7007 that is not on a simulator: ...
```

Something on this Mac, such as an app in an Android emulator or a browser with Storybook open, connected to the
port of the capture. It is turned away too. When the app reaches the CLI through a proxy of your own,
pass `--host`, and such a connection is taken.

On Android there are other causes too: [Capture on Android](android.md#the-app-never-connects).

## The app crashes

```text
error: the app com.example.myapp exited before any story was captured, probably a crash: look for its crash report in ~/Library/Logs/DiagnosticReports
```

Open the newest `.ips` file for your app in `~/Library/Logs/DiagnosticReports` (on CI, upload
that folder as an artifact). A crash at launch is usually native: a missing native module in the
cached app (rebuild it), or an iOS runtime the app does not support yet.

**There is no crash report**, and the app was built with Xcode 27: iOS 27 stops an app that was built
with its SDK and has no `UIApplicationSceneManifest` in its `Info.plist`, which is how `expo prebuild`
makes one today. Capture on an older iOS. With `devices` and no `runtime` in the
[config](../reference/config-file.md#platformsios) targus picks one by itself; otherwise name one there
(`runtime: 'iOS 26.2'`), and install it with `xcodebuild -downloadPlatform iOS -buildVersion 26.2` if
the Mac has none.

```text
warning: iPhone 16 (iOS 27.2) does not launch this app, which has no UIApplicationSceneManifest
```

That is the same, said before the capture: the `runtime` or the `udid` in the config, or `--udid`, asks
for iOS 27. Leave `runtime` out, or name an older iOS.

**The crash report shows `RCTFatal`**, and the simulator's log says
`Wrong bytecode version. Expected 98 but got 99`: the app has two versions of `hermes-compiler` in
`node_modules`, and Xcode compiled the JavaScript with the one that does not match. Run
`bash scripts/bundle-js.sh`, which puts the JavaScript in without compiling it. The build script that
`targus init` writes does that by itself.

```text
the app com.example.myapp exited while it showed chart--live, probably a crash: look for its crash report in ~/Library/Logs/DiagnosticReports
the app stopped responding while it showed chart--live: look for an endless loop in that story, or leave it out with `parameters.targus.skip`
```

One story ended the app, or stopped its JavaScript. targus starts the app again and captures the story once
more. If it happens again, the story is an `error` with this message in the review, and the capture goes on with the
next one. When the second try works, the log is the only trace: look into the story all the same.

```text
error: the app com.example.myapp exited while it showed chart--live, probably a crash: ... It was the last of 3 stories in a row to do so (...); the partial capture was discarded
```

Then it is probably not the stories, but the app, or what an earlier story left behind. Nothing is
published from a partial capture.

## A simulator setting cannot be read

```text
error: cannot read what simulator 5C0A... has for content_size, so it is not changed: ...
```

targus puts the simulator back as it was after a capture, so it does not change what it cannot read. The
simulator is usually still busy starting: run again, or shut it down first with
`xcrun simctl shutdown <udid>`.

## There is nothing to compare

```text
error: the story index is empty, so there is nothing to compare: check the `stories` glob in .rnstorybook/main and that the app was built with Storybook and its regenerated storybook.requires
error: --filter or --limit left out every story, so there is nothing to compare: loosen them
error: all 12 stories are skipped by `parameters.targus.skip`, so there is nothing to compare: capture at least one story
```

`targus run` refuses a capture with no stories before it opens a build; `targus capture` writes it and
warns. When most stories are gone,
but not all, the build is published and its check waits until a reviewer confirms that they were
meant to go ([rule 7](review.md#how-baselines-and-approvals-work)). Check the `stories` glob in
`.rnstorybook/main.ts`, that `storybook.requires.ts` was regenerated before the bundle was built,
and the `--filter` you passed. If every story is skipped, remove `skip` from at least one, or from
`.rnstorybook/preview.tsx` if it is set there for all of them.

## The screenshots look wrong

| You see                                                    | Why, and the fix                                                                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| The Storybook sidebar or addons panel                      | [Capture mode](prepare-your-app.md#3-switch-storybook-into-capture-mode) is not on, so `onDeviceUI` is.                                                              |
| `blank (3): ...` in the summary, single-colour images      | The app drew nothing: the screenshot was taken before the story did, or the story renders nothing. On iOS the status bar and the home indicator do not count. Give those stories a [`delay`](../reference/story-parameters.md), or raise `--settle`.       |
| The story as it was before your change                     | The app is older than the source: run `bash scripts/bundle-js.sh`, or build the web Storybook again, then run targus. Outside CI, `targus run` warns about it. |
| A system notification over the app                         | targus silences the "Ready for Apple Intelligence" notice when it boots the simulator. If it still shows, the simulator was booted before targus ran: shut it down and run again. Any other notice is not handled yet. |
| Every story changed, by a little                           | The capture environment moved: another Xcode, iOS runtime or device. Pin them; see [Review](review.md#when-everything-changed-at-once). Compare the device and appearance on the two builds: a baseline captured in the other light or dark mode changes every story whose theme follows the system. |
| Every story changed, only at the screen's corners and the Dynamic Island | The baselines come from a CLI that did not draw them black. Approve that one build; it does not happen again. |
| The dark snapshot looks like the light one, `warning: the app stays in light mode` | The app does not follow the system: see [Appearances](../reference/story-parameters.md#appearances). |
| A dark snapshot is in light mode, `because the story or a decorator sets it with Appearance.setColorScheme` | Remove the call, or use a mode: see [If the dark picture looks light](dark-mode-and-text-sizes.md#if-the-dark-picture-looks-light). |
| `content below the fold is not captured: ...`               | targus could not measure the app, so a story that is taller than the screen is cut. The line, which the end of the run repeats when it is about the whole app and the build page shows as a notice, says why: update `@targus/react-native`, add `withTargus`, or capture on a device whose screen the app fills. Under the line of one story it is about that story alone: with `the story looks different at another place on the screen`, set `parameters.targus.fullHeight: false` on it. See [Long screens](prepare-your-app.md#long-screens). |
| `3 stories have only the first screen in the picture` | targus could not lay them out any taller. The run said why with `content below the fold is not captured`, once for the whole app, or under the line of the story it is about. |
| `2 stories have content that is not in their picture` | A list with a fixed height, a native `Modal`, or a story that is too tall. See [Long screens](prepare-your-app.md#long-screens). |
| An image is missing, `captured without all remote images` | It failed to load, or took longer than 5 seconds. Use an image from the app's own bundle in the story. |
| A native dialog over later stories                         | A dialog the app opens with `Alert`, `ActionSheetIOS` or `Share` is closed by starting the app again. That needs `withTargus`, and does not see one that another native module opens: leave such a story out with `parameters.targus.skip`. |
| A story differs on every run                               | The story is not deterministic: the current date, random data, a remote image, an animation. See [Make stories deterministic](prepare-your-app.md#4-make-stories-deterministic). |

## A story is `unstable`, `error` or `skipped`

The capture prints one line per story and a summary at the end.

- **`UNSTABLE after 3 attempts`**: the screenshots of an attempt never matched, even after
  doubling the wait, or a spinner (`ActivityIndicator`, a refreshing `RefreshControl`) was on screen.
  Reduce Motion is on during a capture, so an animation that respects it holds still. For others
  use `parameters.targus.skip`, a `delay`, or a still frame under targus. Unstable stories never block the check, and their
  capture never replaces the baseline. Only what kept moving is left out: when the rest of the
  story differs from its baseline, the story is `changed` and asks for review.
- **`ERROR <message>`**: the story threw while rendering, and the message is the app's own error
  (for example `No QueryClient set`). Give the story the providers it needs. Errors fail the build.
- **`ERROR timeout after 10000ms waiting for storyRendered <storyId>`**: Storybook never said that
  the story was rendered. A loader or a `beforeEach` is still waiting for something, often the
  network. What they throw is reported at once, as the story's error.
- **`ERROR the app does not go into dark mode while this story is on screen`**: the app follows the system with
  the other stories, but something this one shows keeps it from that. Give the story
  `appearances: []` if its dark picture is not worth more.
- **`ERROR play function: it did not finish within 10000 ms`**: the play function waits for something that
  never comes, such as an element that is not there. Raise `--render-timeout` only if it really is slow.
- **`ERROR play function: ...`** with another text: the play function threw, and the text is what it
  threw. On a device it has no `canvas` and no `userEvent`: see [Play functions](play-functions.md#on-a-device).
- **`ERROR timeout after 10000ms: the app is still rendering <storyId>`**: the story keeps
  JavaScript busy. Raise `--render-timeout` only if it really is slow.
- **`ERROR timeout after 10000ms: <storyId> never mounted inside withTargus`**: a decorator outside
  `withTargus` threw, or renders nothing yet. Put `withTargus` last in `decorators`, so that it
  reports the error; see [Add the decorator](prepare-your-app.md#2-add-the-withtargus-decorator).
- **`ERROR the app keeps showing <other story> in place of this story`**: something in the story
  makes Storybook open another one, for example a link that runs when the story mounts.
- **`ERROR the mode dark sets a global the app's Storybook does not have (theme)`**: declare it in
  `initialGlobals` or `globalTypes` of `.rnstorybook/preview`. See
  [Modes](../reference/story-parameters.md#modes).
- **`ERROR two variants of this story are named dark`**: a mode has the name of an appearance or a text
  size that the story is captured in too. Rename the mode.
- **`ERROR invalid parameters.targus: delay: Too big: expected number to be <=10000`**: a story
  parameter has the wrong type or is out of range. See [Story parameters](../reference/story-parameters.md).
- **`SKIPPED (by its parameters)`**: the story asked to be left out, with `parameters.targus.skip` or
  the `disableSnapshot` it has for Chromatic. Not an error.

```text
warning: the app does not run the withTargus decorator, so a story that throws is captured as a picture of an error box: add withTargus to `decorators` in .rnstorybook/preview.tsx
```

No story reported through the decorator in the whole capture. Add it, or check that nothing
replaces the `decorators` of `preview.tsx`.

## The token is rejected (exit 3)

```text
error: TARGUS_TOKEN is not set: export the project token
error: TARGUS_TOKEN is empty: export the project token
error: TARGUS_TOKEN has a space, a line break or another character no token has: copy it again
error: the targus API at https://<targus host> rejected TARGUS_TOKEN: export a token of this project; make a new one in its settings, under Tokens (a revoked token, or one whose project was deleted, is rejected)
```

The token is read only from `TARGUS_TOKEN`; there is no flag. In GitHub Actions, check that the
secret exists and is passed to the step with `env: TARGUS_TOKEN: ${{ secrets.TARGUS_TOKEN }}`.
Secrets are not passed to workflows triggered from forks. A rejected token is wrong, revoked, or
belongs to a deleted project. Someone who can push to the repository can make a new one in the
[project's settings](project-settings.md#tokens). When nobody can, the targus admin
[replaces them all](../../apps/api/README.md#tokens-and-deleting-a-project).

## The API is unreachable or is not targus

```text
error: GET /api/projects/current: cannot reach https://<targus host>
  host not found: <targus host>
  check the API URL (TARGUS_API_URL or --api-url) and that the targus API is reachable
```

Check `TARGUS_API_URL` (or `--api-url`). Without either, the CLI talks to
`http://localhost:8787`, the local development server, which is rarely what you want in CI.

```text
error: https://example.com does not answer GET /api/projects/current: check that --api-url or TARGUS_API_URL is the targus API, and that it runs a version as new as this CLI
```

The address answers, but it is not the targus API, or the service is older than your CLI. Give
the service's root address, without `/api` at the end.

```text
error: TARGUS_API_URL "targus.example.com" has no http:// or https:// scheme
  set --api-url or TARGUS_API_URL to the targus API's address, for example https://targus.example.com
```

The URL itself is malformed. Other reasons in the same form: `ends in /api, which targus adds
itself`, `has a ?query or #fragment`, `contains a user name or password; the token belongs in
TARGUS_TOKEN`.

```text
error: TARGUS_API_URL "http://targus.example.com" uses http://, which would send TARGUS_TOKEN unencrypted; use https://, or set TARGUS_ALLOW_HTTP=1 for a server on a private network
error: GET /api/projects/current: http://targus.example.com redirects to https://targus.example.com: set --api-url or TARGUS_API_URL to the address it redirects to
```

Every request carries the project token, so targus does not send it in the clear, nor after a
redirect. Set the address with `https://`.

```text
warning: POST /api/builds failed with 503: Service Unavailable; retrying in 1s (attempt 3 of 4)
```

Not an error yet: network failures, timeouts, 429 and 5xx are retried up to four times. The run
fails with `(gave up after 4 attempts)` only when the last attempt fails too.

## Git: shallow clone, base branch, detached HEAD

```text
error: this checkout is a shallow clone, so targus cannot find the merge base with the base branch or its ancestors, and every story would be reported as new. Fetch the full history: ...
```

On GitHub Actions, set `fetch-depth: 0` on `actions/checkout`. Elsewhere, run
`git fetch --unshallow` before `targus run`.

```text
error: cannot find the base branch main: origin has no such branch and there is no local main; pass --base-branch
```

The project's default branch is not the repository's. Correct it in the
[project's settings](project-settings.md#general), or pass another with `--base-branch`.

```text
error: cannot tell the branch (detached HEAD): pass --branch
error: cannot tell the branch: run targus in a git checkout, or pass --branch
```

Your CI checks out a commit, not a branch, and is not [one targus knows](../reference/cli.md#branch-pull-request-and-baseline).
Pass `--branch` and, for pull requests, `--pr`.

```text
error: this checkout does not contain <sha>, the commit this job is for: check that commit out, or pass --sha with the commit that is checked out
```

The stories in this checkout are not the pull request's, so its check would say something false. On
GitHub Actions this is a `pull_request_target` workflow, which checks out the base branch: use
`pull_request`, or set `ref: ${{ github.event.pull_request.head.sha }}` on `actions/checkout`. That
runs the pull request's code with your secrets, so never do it for pull requests from forks. A
`workflow_run` workflow checks out the default branch in the same way: capture in the first workflow
and [publish that capture](../reference/cli.md#jobs-that-handle-someone-elses-code) in the second.

```text
warning: this job may run the code of a pull request, so its build is on workflow_run:main and not on main: pass --branch main if the code is always that branch's
```

The job runs on the default branch because of its event, such as `workflow_run` or `issue_comment`, and
nothing says that the code is that branch's too. See
[Jobs that handle someone else's code](../reference/cli.md#jobs-that-handle-someone-elses-code).

```text
error: cannot read git HEAD: run targus in a git checkout
  git: fatal: detected dubious ownership in repository at '/work'
```

targus repeats what git said. In a container that runs as another user than the one that owns the
checkout, run `git config --global --add safe.directory "$PWD"` first.

```text
warning: could not fetch main from origin; using origin/main, which may be stale
```

The run continues against your local copy of the base branch. Fine on a laptop offline; on CI,
check the runner's network and credentials.

```text
warning: 3f2a9c1, where this branch starts, has no finished build, so it is compared with build #41 (0b7de12), 2 commits before it. What changed in between shows up here too: run targus on every push to the default branch
warning: there is no build to compare with, so every story is new: run targus on the default branch first
```

The run goes on. Check that the workflow runs on every push to the default branch, and that nothing
cancels those runs.

## Every story is new

```text
warning: there is no build to compare with, so every story is new: run targus on the default branch first
```

There is no baseline yet. On a pull request that is so until the default branch has had a build: merge the
workflow first, or run `npx targus run` on the default branch yourself. After that, every story is new again only when

- the pull request starts from a commit of before the first build: update the branch;
- it is captured for a [device](several-devices.md#in-ci) or a target that the default branch does not
  have yet: that is expected, once;
- the project's [default branch](project-settings.md#general) in targus is not the one of the repository.

## The check does not appear on the PR

One of the last lines of `targus run` says what happened to the check:

| Line                                                                          | Meaning                                                                                                     |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `check: targus/ios on 9b1c2de`                                                | Created, on that commit. If it is not on the PR, that is not the PR's newest commit: pass the right one with `--sha`. |
| `check: none (the project has no GitHub App installation)`                | Ask your targus admin to install the targus GitHub App on the repository's account or org and record the installation on the project ([how](quickstart.md#get-a-project-token)). Until then nobody can open its builds either. |
| `check: none (the server has no GitHub App configured)`                   | The targus service itself has no GitHub App set up. An admin issue.                                         |
| `check: still being created by an earlier attempt or a review`            | A retried submission or a review is creating it right now. Nothing to do: it appears on the PR shortly. |
| `check: not created, GitHub failed; the next review of this build creates it` | GitHub was unavailable, or it does not have the commit yet: push it. The first review decision on the build then creates the check. |
| ``check: not created, GitHub failed; run `targus run` again to retry``         | The same, for a build with nothing to review, so no review will create the check. Push the commit if it is not pushed yet, then run again. |

## A flag or a setting is missing

```text
error: pass --device and --app
error: pass --storybook <dir or url> for web, or set platforms.web.storybook in the targus config
error: `targus capture` captures one platform: pass --platform ios, android or web
error: --udid is for ios, and --platform names only web: ...
```

targus found no config file with the setting, usually because it runs in another folder than the one with
`targus.config.ts`. Run it there, or name the file with `--config`. `targus capture` does one platform at a
time; `targus run` does all of them.

## The config file

```text
error: cannot load the targus config targus.config.ts: Cannot find package '@targus/cli' imported from ...
```

The file imports `defineConfig` from a package that the project does not have, as with a CLI that runs
from a checkout. Install `@targus/cli`, or leave out the import and `defineConfig( )` around the settings.

```text
error: cannot load targus.config.ts: a TypeScript config needs Node 22.18 or later ...
error: targus.config.ts has no default export: end it with `export default defineConfig({ ... })`
error: . has both targus.config.ts and targus.config.json: keep one
error: invalid targus.config.ts:
  - platforms.ios: Unrecognized key: "aps"
```

Each names its fix. An unknown key is an error on purpose: a typo would otherwise be a setting that does
nothing. Every key is in the [config file reference](../reference/config-file.md).

## Capture of a web Storybook

```text
error: web capture needs the playwright-core package: add it to the project that runs targus ...
error: cannot start Chromium (...): run in the mcr.microsoft.com/playwright image that matches your playwright-core version, or install the browser with `npx playwright-core install chromium`
```

Each version of `playwright-core` needs the Chromium that was made for it. After an update, install the
browser again, and in CI change the image to the same version. A CLI that runs from a checkout uses the
`playwright-core` of the checkout ([what you need](web.md#what-you-need)).

```text
error: --storybook storybook-static does not exist: ...
error: --storybook storybook-static has no index.json: pass the directory `storybook build` wrote, or the http:// or https:// URL of a running Storybook
```

Build the Storybook first, and check the folder: `storybook build` writes to `storybook-static` unless
`--output-dir` says otherwise.

```text
error: cannot fetch http://localhost:6006/index.json: is the Storybook reachable?
error: http://localhost:6006/index.json answered 404: is --storybook a built Storybook (storybook build)?
error: http://localhost:6006/index.json is not JSON: pass the address of a Storybook, without ?path=...
```

The address has to be the root of the Storybook, as in `http://localhost:6006`, and the server has to run
while targus does. One behind a login answers with its sign-in page, which is not JSON.

## The simulator and the app bundle

```text
error: no simulator with UDID <udid>: `xcrun simctl list devices available` shows the UDID of each one
error: xcrun simctl boot <udid> failed: Invalid device or device pair: <udid>
```

UDIDs differ on every machine. Pass the type instead, `--device "iPhone 16"`, and targus finds or
creates the simulator ([Several devices](several-devices.md#the-simulators-targus-creates)).

```text
error: no simulator type is called "iPad mini": use "iPad mini (A17 Pro)" or "iPad mini (6th generation)"
error: iPhone 16 needs a runtime this Mac does not have for it: iOS 26.0. Installed: iOS 26.2, iOS 27.2
```

Use one of the names in the message, or of `xcrun simctl list devicetypes`. For a missing iOS version,
change `runtime` in the config file, or install it in Xcode under Settings, Components.

```text
error: Storybook.app does not support iPad (UIDeviceFamily): iPad mini (A17 Pro) would show it in a small window. ...
```

Set `ios.supportsTablet` in `app.json` (Expo), or add iPad to the target's devices in Xcode, and build the
app again.

```text
warning: the baseline was captured on iOS 26.0, which this Mac cannot use for iPhone 16: using iOS 26.2. ...
```

Another iOS version draws text and shadows a little differently, so every story may show as changed.
Install the version, or [move to a new one](several-devices.md#the-ios-version) in a pull request of
its own.

```text
error: could not read the simulator list: its output is not JSON (it starts with "xcrun: warning: ...")
```

Run `xcrun simctl list devices --json` yourself to see what it prints, and check that
`xcode-select -p` points at the Xcode you expect.

```text
error: --app build/Storybook.app does not exist: pass the .app directory built for the iOS simulator
error: --app build/Storybook.app has no Info.plist: pass the .app directory built for the iOS simulator
```

`--app` is the `.app` directory from a **simulator** build (`-sdk iphonesimulator`), not an
`.ipa`, an archive or a device build.

```text
error: command not found: xcrun
  install Xcode and its command line tools (xcode-select --install)
```

```text
error: port 7007 is already in use
  stop the other process using it (another targus or Storybook server?) or pass --port
```

Another capture or a Storybook server holds the channel port. Find it with
`lsof -nP -iTCP:7007 -sTCP:LISTEN`. On a self-hosted runner, stop leftovers at the end of each job.
A running Metro or `expo start` holds it when `withStorybook` in `metro.config.js` is given a
`websockets` option, because Storybook then starts its own channel server on that port; stop
Metro before capturing, or set `STORYBOOK_SERVER=false` for it.

```text
error: xcrun simctl bootstatus <udid> -b did not finish within 5m and was stopped
```

The simulator hung while booting. Delete and recreate it (`xcrun simctl delete <udid>`); on a
self-hosted runner, check free disk space.

```text
error: the first boot of simulator <udid> did not finish; shut it down with `xcrun simctl shutdown <udid>` if it is still booted, then run again
warning: could not stop system/com.apple.followupd; its notices may reach screenshots: ...
```

On a simulator's first boot, targus switches off the services that post system notices, then
reboots it. The error means that sequence failed partway; once the simulator is shut down, the
next run's boot finishes the job. The warning means the simulator refused to stop one of those
services. The capture goes on, so check its first screenshots for a banner.

## The Xcode build fails inside a dependency

```text
node_modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI/Runtime/Values/JavaScriptObject.swift:946:36: error: sending 'slot' risks causing data races
```

A compile error in a file under `node_modules/` comes from the Xcode release, not from your
scripts or targus. The line above is Expo SDK 58 on Xcode 26.2: Expo's native modules are
compiled from source on every build, and a Swift compiler older than the SDK expects rejects
them. Use an Xcode that your Expo SDK supports
([Expo's compatibility notes](https://github.com/expo/fyi/blob/main/expo-sdk-xcode-compatibility.md)),
on your Mac and on the CI runner image (`xcodebuild -version` prints it), then delete
`build/derived` and build again. For this error, pinning `expo-modules-jsi` back does not help: 58.0.21 has the same code.

## Results the server refuses

```text
error: POST /api/builds/<id>/results failed with 409: the results allow 20 differing pixels in an unchanged story, but this project allows 50: run `targus run` again
```

The project's limit changed while your build was open. Run again.

```text
error: POST /api/builds/<id>/results failed with 409: build <id> already has other results; the build already has different results, from another submission
```

Something else stored different results for this build first. A retry of the same submission is
not refused (the service answers it as it did the first time), so this is not a lost response.
Run `targus run` again: every run opens a new build.

```text
error: this CLI and the targus server do not match: upgrade the older one
error: POST /api/builds failed with 400: this targus server needs a newer @targus/cli: upgrade it
```

The server was upgraded and the CLI was not, or the other way round. Raise `@targus/cli` wherever its version
is pinned, in `package.json` and in the CI jobs, together with the server.

```text
error: PUT /api/images/<hash> failed with 413: image larger than 25 MB
```

A screenshot of a page is over the 25 MB upload limit. On a device targus captures only the screen of
a story that would get larger than that. On the web, make the story smaller, or lower `--pixel-ratio`.

## The Storybook is not published

```text
error: the targus server at https://<targus host> takes no Storybooks: its publishedStorybook feature is off, or it is older than this CLI
```

Whoever runs the server turns the feature on, with
[`FEATURES`](../../apps/api/README.md#feature-flags). Until then leave `targus publish` out.

```text
error: --storybook storybook-static has no iframe.html: publishing needs the directory `storybook build` wrote
error: cannot publish the Storybook in storybook-static: intro.mp4 is 31.0 MB, and a file may have 25.0 MB
```

Pass what `storybook build` wrote, of Storybook 7 or later, and keep large media out of it.

`targus run` reports the same problems as `warning: the Storybook is not published: ...` and keeps
its exit code. `storybook: not published by this run, since there is no <dir>` is no problem when
another job of the workflow publishes it.

## Could not load the published Storybook

```text
a published Storybook opens only over https, and in Safari 16.4 or another browser as new
```

The browser did not say what it loads the files of the Storybook for, so targus cannot tell a frame
from a tab, where the Storybook could pass itself off as targus. Browsers say so since 2023 at the
latest, and only over https or on `localhost`. Open targus at its https address, and update the browser.
If both are right, something between them removes the `Sec-Fetch-Dest` header.

## The props of a story are missing

```
warning: the props and args of the stories were not stored: PUT /api/builds/<id>/stories failed with 503: Service Unavailable
```

The build itself is complete and its check is right; only what the review UI shows
[about the story](review.md#about-the-story) is missing. The next run stores it again.

`warning: the props and args of the stories left out are missing: ...` is the same for the stories that
`--filter` or `--only-changed` left out: those are read from the baseline build.

```
warning: the details of the stories are too large, so the props were left out
```

They are limited to 1 MB for a build. Only a very large Storybook reaches that, by its number of stories
and documented props: each value is already cut to 300 characters. The args are left out as well when
that is not enough. There is nothing to repair.

```
warning: Storybook did not say what these stories are made of: ui-button--primary
```

The stories are captured, but the page or the app did not answer when asked for their props. When it is
every story of an app, its on-device Storybook is too old to tell.

```
warning: the stories have no link to their files: commit 1a2b3c4 has none of them, such as ./src/Button.stories.tsx
```

The story files are not in the commit that the build is for: they are not committed yet, or `--sha` names
another commit.

## Captures on disk (`compare`, `--from-capture`)

```text
error: no manifest.json in visual/current: pass a directory `targus capture` wrote
error: visual/current/manifest.json is not valid JSON: is it a targus capture?
error: visual/current/button--primary.png does not match its manifest hash; the capture in visual/current was modified
```

Point the flag at a directory written by `targus capture`, and do not edit its files.
`error: unexpected error: Invalid file signature` also means a damaged PNG in a capture
directory: capture again.

## Still stuck

Run again with `TARGUS_DEBUG=1` and keep the full output. Errors from the service include a
`(request id: ...)`; quote it when you report the problem. You can also paste the log into an AI
agent with the [debugging prompt](../prompts/README.md#debug-a-failed-run).
