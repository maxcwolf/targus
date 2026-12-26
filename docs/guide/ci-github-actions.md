# Run targus in GitHub Actions

One job, on every pull request and every push to `main`:

- **Pull requests** get a `targus/ios` check that stays pending until each visual change is
  approved.
- **Pushes to `main`** give later pull requests something to be compared with, with the approvals
  from the merged PR applied.

The job builds the native simulator app only when native code changes, and otherwise just
re-bundles the JavaScript into a cached copy. Expect roughly a second per story, plus a few minutes
of setup. To capture only the stories a pull request can affect, see
[Capture only what changed](only-changed.md).

**Before you start:** [prepare your app](prepare-your-app.md) (the decorator, the Storybook switch
and the two build scripts), and have a project token. The [CI prompt](../prompts/add-github-actions.md)
has an AI agent write this workflow for your repository.

## 1. Add the secret and the URL

In the repository's **Settings → Secrets and variables → Actions**:

- a secret `TARGUS_TOKEN` holding the project token;
- the workflow below sets `TARGUS_API_URL` to your targus service's address. Change it, or make
  it a repository variable.

## 2. Add the workflow

Save as `.github/workflows/targus.yml`, then replace `MyApp` with your app's name (the same one as
in `scripts/build-ios-sim.sh`) and `https://<targus host>` with your service's address:

```yaml
name: targus

on:
  push:
    branches: [main]
  pull_request:

# A newer push to a pull request replaces the run in progress. A build on main is never
# cancelled: later pull requests need it as their baseline.
concurrency:
  group: targus-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

permissions:
  contents: read

env:
  TARGUS_API_URL: https://<targus host>
  DEVICE_TYPE: iPhone 16
  APP: build/MyApp.app

jobs:
  visual-ios:
    # Pin the image: another Xcode or iOS runtime renders text and shadows a little
    # differently, and every story would show as changed.
    runs-on: macos-26
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # targus run needs the history to find the merge base with main

      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: corepack enable
      - run: yarn install --immutable

      # The native app changes only when native inputs do (Expo SDK, native modules, app.json).
      # Its Expo fingerprint plus the Xcode version is the cache key.
      - name: Fingerprint the native app
        id: fingerprint
        run: |
          hash=$(npx @expo/fingerprint fingerprint:generate --platform ios | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>console.log(JSON.parse(s).hash))')
          xcode=$(xcodebuild -version | awk 'NR==2 {print $3}')
          echo "key=targus-ios-app-v1-xcode-$xcode-$hash" >> "$GITHUB_OUTPUT"

      - name: Restore the simulator app
        id: app-cache
        uses: actions/cache/restore@v4
        with:
          path: ${{ env.APP }}
          key: ${{ steps.fingerprint.outputs.key }}

      - name: Build the simulator app on a fingerprint miss
        if: steps.app-cache.outputs.cache-hit != 'true'
        run: bash scripts/build-ios-sim.sh

      - name: Save the simulator app
        if: steps.app-cache.outputs.cache-hit != 'true'
        uses: actions/cache/save@v4
        with:
          path: ${{ env.APP }}
          key: ${{ steps.fingerprint.outputs.key }}

      - name: Re-bundle the JavaScript and swap it into the app
        run: bash scripts/bundle-js.sh

      # Create the simulator, but leave it shut down: `targus run` boots it and keeps system
      # notices, such as "Ready for Apple Intelligence", out of the screenshots. No wait is needed.
      - name: Create the simulator
        id: simulator
        run: |
          udid=$(xcrun simctl create targus-ci "$DEVICE_TYPE")
          echo "udid=$udid" >> "$GITHUB_OUTPUT"

      - name: Capture and publish
        env:
          TARGUS_TOKEN: ${{ secrets.TARGUS_TOKEN }}
        run: |
          npx targus run \
            --udid "${{ steps.simulator.outputs.udid }}" \
            --device-name "$DEVICE_TYPE" \
            --app "$APP" \
            --out visual/current \
            --connect-timeout 120000

      - name: Upload the capture
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: targus-capture
          path: visual/current
          if-no-files-found: ignore
          retention-days: 7
```

Why the less obvious lines are there:

- **`fetch-depth: 0`.** `targus run` finds the commit your branch started from to pick the
  baseline, and refuses a shallow clone, which would make every story `new`.
- **`--device-name`.** It is recorded on the build. Baselines are not kept per device, so
  capture every build on the same device type and iOS runtime, or each switch shows every story
  as changed. To review a second device next to the first, give it its own baselines with `--target`.
- **`--connect-timeout 120000`.** The first launch of a freshly installed app on a cold CI
  simulator can take longer than the default minute.
- **`runs-on: macos-26`.** Its default Xcode has to be one your Expo SDK supports; check the
  image's Xcode list in [actions/runner-images](https://github.com/actions/runner-images), and
  select another installed Xcode with `sudo xcode-select -s` in a step if needed.
- **Pull requests from forks** get no secrets, so `targus run` stops with `TARGUS_TOKEN is not
  set`. Skip the job for them with
  `if: github.event.pull_request.head.repo.full_name == github.repository || github.event_name == 'push'`
  on the job, or accept the failure.
- **The job passes even when stories changed.** `targus run` exits `0` with changes pending; the
  `targus/ios` check is what gates the merge, not the job. The job fails only when the capture or
  the upload fails, or a story throws while rendering. Two flags
  [change that](../reference/cli.md#exit-codes).

There is no flag for the commit, the branch or the pull request: targus reads them from GitHub
Actions, and puts the check on the pull request's own commit, not on the merge that
`actions/checkout` makes of it. The default branch is the one in the
[project's settings](project-settings.md#general).

### In a monorepo

When the app is a package such as `apps/storybook`, the scripts, `build/` and `visual/` live
there. Set the job's default working directory, and prefix the paths that actions (not `run:`
steps) resolve from the repository root:

```yaml
    defaults:
      run:
        working-directory: apps/storybook
    # ...in actions/cache/restore, actions/cache/save and actions/upload-artifact:
    #   path: apps/storybook/${{ env.APP }}   and   path: apps/storybook/visual/current
```

Install dependencies from the repository root (`working-directory: .` on that step), and run
the CLI with the app's own script runner, for example `yarn workspace <app package name> targus run ...`.

## 3. Open a pull request

1. Merge the workflow to `main` first, or push to `main` once: the first `main` build is the
   baseline. Its stories are accepted without a review, and its check says so: "First build: 42
   stories are now the baseline". A story that failed to render makes the check red, but does not
   hold the others back: pull requests are compared with them all the same.
2. Open a pull request that changes a component. The job's log ends with a count per state and a
   review URL, and the PR shows the `targus/ios` check: "3 changes awaiting review".
3. Click the check on the PR, sign in with GitHub and [review the changes](review.md).
   The check turns green when every change is approved.

## 4. Make the check required

Once the team trusts the results (a week of informational runs is a good start), add `targus/ios`
to the branch protection rule or ruleset for `main` as a required status check. From then on a
pull request with unreviewed or denied visual changes cannot merge.

### Skip a change that cannot affect a story

A required check has to be set on every pull request. Leaving targus out for a change to the docs,
with a `paths` filter for example, would leave it waiting for ever. Set it with `targus skip`
instead, which needs no simulator and no Mac:

```yaml
name: targus skip

on:
  pull_request:
    paths: [docs/**]

jobs:
  skip:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: corepack enable && yarn install --immutable
      # A pull request that changes anything else gets a real run.
      - id: changes
        run: |
          other=$(git diff --name-only "origin/${{ github.base_ref }}...HEAD" -- . ':!docs')
          echo "only-docs=$([ -z "$other" ] && echo true)" >> "$GITHUB_OUTPUT"
      - if: steps.changes.outputs.only-docs == 'true'
        run: npx targus skip
        env:
          TARGUS_API_URL: https://<targus host>
          TARGUS_TOKEN: ${{ secrets.TARGUS_TOKEN }}
```

and add `paths-ignore: [docs/**]` under `pull_request` in `targus.yml`. A commit that has a build
keeps the check of the build.

## Self-hosted Mac runners

A self-hosted runner keeps its state between jobs, so:

- Create the simulator once under a unique name and reuse it, rather than creating one per job;
  shut it down at the end of the job (`if: always()`).
- Keep a single iOS runtime for it. Two simulators named "iPhone 16" on different runtimes render
  differently.
- Make sure nothing else listens on port 7007, the Storybook channel port, when the job starts.
- Run one targus job at a time per machine: two captures cannot share the port.

## Until the packages are on npm

Check out the targus repository beside yours and build the two packages there, as
[Prepare your app](prepare-your-app.md#1-install-the-packages) describes. The targus repository
is public, so the checkout needs no key; pin it with `ref:` to a commit you have tested, or every
change to targus reaches your CI at once. Check out both repositories side by side, set `working-directory: my-app` as the job default (or on each
step), and add the build before `yarn install`:

```yaml
    defaults:
      run:
        working-directory: my-app
    steps:
      - uses: actions/checkout@v4
        with:
          path: my-app
          fetch-depth: 0
      - uses: actions/checkout@v4
        with:
          repository: maxcwolf/targus
          ref: <a tested targus commit>
          path: targus
      - uses: actions/setup-node@v4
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

Run the CLI as `yarn targus run ...` instead of `npx targus run ...`.

## Other CI providers

[CircleCI](ci-circleci.md) has its own recipe. Anywhere else, the job is the same five steps:
full git history, build or restore the simulator app, re-bundle the JavaScript, create a simulator
(left shut down: targus boots it), and `targus run` with `TARGUS_TOKEN` set. On Bitrise, Buildkite,
Codemagic and GitLab CI targus reads the branch and the pull request itself. On EAS and any other
service pass `--branch` and `--pr` ([what is read where](../reference/cli.md#branch-pull-request-and-baseline)).
