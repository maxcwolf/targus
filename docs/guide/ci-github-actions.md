# Run targus in GitHub Actions

One workflow, on every pull request and every push to the default branch:

- **Pull requests** get a `targus/ios` check that waits until somebody has approved each visual change.
- **Pushes to the default branch** make the builds that later pull requests are compared with.

The native app is built only when native code changed, and is otherwise taken from the cache with the
current JavaScript put into it. Reckon with a second or two per story and a few minutes around it. To
capture only the stories a pull request can affect, see [Capture only what changed](only-changed.md).

This page is about iOS. For a web Storybook see [Capture a web Storybook](web.md#run-it-in-github-actions),
for Android, in beta, [Capture on Android](android.md#in-ci).

## 1. Add the workflow

[`targus init`](quickstart.md#1-set-the-app-up) has written it: `.github/workflows/targus.yml`, with the
package manager, the folder and the default branch of your repository. Nothing to do but to commit it.

Without `init` you need a [prepared app](prepare-your-app.md) with its two build scripts, and this, here
for an Expo app that uses npm:

<details>
<summary><code>.github/workflows/targus.yml</code>, as <code>targus init</code> writes it</summary>

```yaml
name: targus

on:
  push:
    branches: ["main"]
  pull_request:

# A newer push to a pull request replaces its run. A build of main always finishes: later
# pull requests are compared with it.
concurrency:
  group: targus-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

permissions:
  contents: read

env:
  TARGUS_API_URL: ${{ vars.TARGUS_API_URL }}

jobs:
  ios:
    if: github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository
    runs-on: macos-26 # its Xcode has to be one that builds the app
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0 # targus needs the history to find what to compare with
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: npm ci

      - name: Fingerprint the native app
        id: native
        run: |
          hash=$(npx @expo/fingerprint fingerprint:generate --platform ios | node -p 'JSON.parse(fs.readFileSync(0, "utf8")).hash')
          script=$(git hash-object scripts/build-ios-sim.sh)
          echo "key=$(xcodebuild -version | awk 'NR==2 {print $3}')-$hash-$script" >> "$GITHUB_OUTPUT"

      - name: Restore the simulator app
        uses: actions/cache/restore@v6
        id: app
        with:
          path: build/Storybook.app
          key: targus-ios-${{ steps.native.outputs.key }}

      - name: Build the simulator app when native code changed
        if: steps.app.outputs.cache-hit != 'true'
        run: bash scripts/build-ios-sim.sh

      - name: Save the simulator app
        if: steps.app.outputs.cache-hit != 'true'
        uses: actions/cache/save@v6
        with:
          path: build/Storybook.app
          key: targus-ios-${{ steps.native.outputs.key }}

      - name: Put the current JavaScript into the app
        run: bash scripts/bundle-js.sh

      - name: Capture and publish
        env:
          TARGUS_TOKEN: ${{ secrets.TARGUS_TOKEN }}
        run: npx targus run --platform ios --out visual/ios --connect-timeout 120000

      - name: Keep the images
        if: always()
        uses: actions/upload-artifact@v7
        with:
          name: targus-ios
          path: visual/ios
          if-no-files-found: ignore
          retention-days: 7
```

</details>

Or have an AI agent write it, with the [CI prompt](../prompts/add-github-actions.md).

## 2. Add the token and the address

In the repository on GitHub, under **Settings**, **Secrets and variables**, **Actions**:

- the secret `TARGUS_TOKEN`: a [token of the project](project-settings.md#tokens);
- the variable `TARGUS_API_URL`: the address of your targus server, `https://<targus host>`.

If Dependabot opens pull requests in the repository, add the same secret under **Dependabot** in the same
menu. GitHub gives its jobs no other secrets, and they would stop with `TARGUS_TOKEN is empty`.

## 3. Open a pull request

1. Merge the workflow into the default branch. If that branch has no build yet, its first one becomes the
   baseline, without a review: "First build: 42 snapshots are now the baseline".
2. Open a pull request that changes a component. It gets the `targus/ios` check: "3 changes awaiting
   review". The end of the job's log has a count per state and the link to the review.
3. Click the check, sign in with GitHub and [review the changes](review.md). The check turns green when
   every change is approved.

**The job is green although stories changed.** It fails only when targus could not capture or publish, or
when a story failed to render. The check holds the pull request back, not the job. Two flags
[change that](../reference/cli.md#exit-codes).

There is no flag for the commit, the branch or the pull request: targus reads them from GitHub Actions,
and puts the check on the pull request's own commit, not on the merge that `actions/checkout` makes of it.

## 4. Make the check required

Once the team trusts the results, add `targus/ios` to the branch protection rule or the ruleset of the
default branch as a required status check. From then on nothing with an unreviewed or denied change can be
merged. With [several devices](several-devices.md) or platforms, each has a check of its own to require.

GitHub waits for a required check for ever if nothing sets it. So decide what happens where the job does
not run:

| Case | What to do |
| --- | --- |
| A merge queue | Add `merge_group:` under `on:` in the workflow. The queue tests a commit of its own, which needs the check too. What was approved in the pull request counts there. |
| Pull requests from forks | They get no secrets, so the workflow skips them. Publish their captures [from a second workflow](../reference/cli.md#jobs-that-handle-someone-elses-code), or have a maintainer push the branch to your repository. |
| Pull requests that change only the docs | [Skip them](#skip-a-change-that-cannot-affect-a-story), with `targus skip` and not with a `paths` filter alone. |

### Skip a change that cannot affect a story

`targus skip` sets the check without a capture. It needs no simulator and no Mac:

```yaml
name: targus skip

on:
  pull_request:
    paths: [docs/**]

jobs:
  skip:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: npm ci
      # A pull request that changes anything else gets a real run.
      - id: changes
        run: |
          other=$(git diff --name-only "origin/${{ github.base_ref }}...HEAD" -- . ':!docs')
          echo "only-docs=$([ -z "$other" ] && echo true)" >> "$GITHUB_OUTPUT"
      - if: steps.changes.outputs.only-docs == 'true'
        run: npx targus skip
        env:
          TARGUS_API_URL: ${{ vars.TARGUS_API_URL }}
          TARGUS_TOKEN: ${{ secrets.TARGUS_TOKEN }}
```

and add `paths-ignore: [docs/**]` under `pull_request:` in `targus.yml`. A commit that has a build
keeps the check of the build.

## Keep the machine the same

Another Xcode, iOS version or simulator type draws text and shadows a little differently, in every story.

- **The iOS version** is the one the baseline was captured on, as long as the runner has it. targus sees to
  that, and warns when it has to use another. To move to a new one, see
  [The iOS version](several-devices.md#the-ios-version).
- **`runs-on: macos-26`**, not `macos-latest`, which moves to the next macOS by itself.
- **Xcode.** The image has several, and its default moves with its updates. It has to be one that
  [your Expo SDK supports](https://github.com/expo/fyi/blob/main/expo-sdk-xcode-compatibility.md). To stay
  on one, name it for the job, and take one from the
  [list of the image](https://github.com/actions/runner-images/blob/main/images/macos/macos-26-arm64-Readme.md#xcode):

  ```yaml
      env:
        DEVELOPER_DIR: /Applications/Xcode_26.5.app/Contents/Developer
  ```

- **The simulator type** is in `devices` in your [config](../reference/config-file.md#devices).

If every story changed at once all the same, see [Review](review.md#when-everything-changed-at-once).

## Why the less obvious lines are there

- **`fetch-depth: 0`.** targus looks in the history for the commit your branch started from, to pick the
  baseline. It refuses a shallow clone, which would make every story `new`.
- **`--connect-timeout 120000`.** The first launch of an app on a new simulator can take longer than the
  minute that is the default.
- **`cancel-in-progress` for pull requests only.** A build of the default branch has to finish: pull
  requests are compared with it.
- **`if:` on the job.** A pull request from a fork gets no secrets, so there is no token to publish with.

## The action

In a workflow of your own, the action does all of it from the cache to the upload of the images, with
one step:

```yaml
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: npm ci
      - uses: maxcwolf/targus@<version>
        with:
          token: ${{ secrets.TARGUS_TOKEN }}
          api-url: ${{ vars.TARGUS_API_URL }}
```

For `<version>` take the tag of a [release](https://github.com/maxcwolf/targus/releases), or before the first
one a commit. The action runs the targus that is installed in your project, and the two scripts that
`targus init` wrote, `scripts/build-ios-sim.sh` and `scripts/bundle-js.sh`. It expects the app where they
put it, in `build/`.

| Input | Meaning |
| --- | --- |
| `token` | The token of the project. |
| `api-url` | The address of the targus server. |
| `platform` | `ios`, the default, or `web`: then build the Storybook and install Chromium in steps before it. |
| `working-directory` | The folder of the app, in a monorepo. |
| `args` | More flags for [`targus run`](../reference/cli.md#targus-run), such as `--only-changed`. |
| `command` | How to start targus; `yarn targus` when you [install it from a checkout](#until-the-packages-are-on-npm). |

## In a monorepo

Run `targus init` in the app's own folder, `apps/mobile` for example. The workflow it writes sets that as
the `working-directory` of the job, installs where the lockfile is, and gives the cache and the upload
paths from the top of the repository.

## Self-hosted Mac runners

A self-hosted runner keeps its state between jobs, so:

- targus uses the simulators it created before, and shuts them down again. Nobody else should use
  the ones named `targus ...`.
- Keep the iOS runtime the baseline was captured on until you
  [move to another](several-devices.md#the-ios-version).
- Make sure nothing else listens on port 7007, the Storybook channel port, when the job starts.
- Run one targus job at a time per machine: two captures cannot share the port. Two devices of one
  job can: [Several devices](several-devices.md#faster-several-simulators-at-once).
- The actions above need version 2.327.1 or later of the runner.

## Until the packages are on npm

The job needs targus [from a checkout](prepare-your-app.md#1-install-the-packages), as your laptop does.
The targus repository is public, so that needs no key. Pin it to a commit you have tested, or every change
to targus reaches your CI at once. Check out both repositories side by side, and build the two packages
before you install:

```yaml
    defaults:
      run:
        working-directory: my-app
    steps:
      - uses: actions/checkout@v7
        with:
          path: my-app
          fetch-depth: 0
      - uses: actions/checkout@v7
        with:
          repository: maxcwolf/targus
          ref: <a tested targus commit>
          path: targus
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: corepack enable
      - name: Build the targus packages
        working-directory: targus
        run: |
          yarn workspaces focus @targus/cli @targus/react-native
          yarn workspace @targus/cli build
          yarn workspace @targus/react-native build
      - run: yarn install --immutable
      # ...the remaining steps as above, with paths under my-app/ for the cache and the artifact
```

Run the CLI as `yarn targus run ...`, never as `npx targus run ...`: npx does not know your script, and
would install whatever has that name on npm.

## Other CI services

[CircleCI](ci-circleci.md) and [EAS](ci-eas.md) have recipes of their own. Anywhere else the job is the same
five steps: the full git history, the packages, the simulator app from the cache or built, the current
JavaScript put into it, and `targus run` with `TARGUS_TOKEN` and `TARGUS_API_URL` set. On Bitrise,
Buildkite, Codemagic and GitLab CI targus reads the branch and the pull request itself; on any other, pass
`--branch` and `--pr` ([what is read where](../reference/cli.md#branch-pull-request-and-baseline)).
