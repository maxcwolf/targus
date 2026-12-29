# Prompt: add the targus GitHub Actions job

Run this after your [first capture](first-capture.md) works. `targus init` has usually written
`.github/workflows/targus.yml` already. This prompt checks it against your repository, and writes it where
`init` could not, as in [Run targus in GitHub Actions](../guide/ci-github-actions.md). You add the `TARGUS_TOKEN` secret yourself; the agent never sees it.

Replace `https://<targus host>` with your targus service's address before you paste.

<details>
<summary><strong>Prompt: Add the targus GitHub Actions job</strong> (click to open, then copy)</summary>

```text
Make sure this repository has a GitHub Actions workflow that runs targus visual capture on every pull
request and every push to the default branch, and that it works here. targus is set up already:
scripts/build-ios-sim.sh builds build/Storybook.app (a Release iOS simulator app),
scripts/bundle-js.sh puts the current JavaScript into it, and targus.config.ts or .json names the app
and the devices. These paths are relative to the app folder: the React Native app's own folder (with its
app.json or ios/ and its package.json), which is the repository root unless this is a monorepo. If
either script is missing, stop and tell me.

First, tell me: the app folder, the default branch name, the package manager and its install
command, the Node version the repo uses, whether it is an Expo app, whether
.github/workflows/targus.yml exists, any existing workflow that already sets up Node or caches
dependencies (reuse its setup steps), and how the app gets the @targus packages (from the registry, or
a "portal:"/"file:" path to a targus checkout beside the repository because they are not published yet).

If .github/workflows/targus.yml does not exist, write it. If it does, compare it with this list and
change only what is missing or wrong:
- on: push to the default branch, and pull_request. Add merge_group if the repository uses a merge queue.
- concurrency: group targus-${{ github.ref }}, cancel-in-progress only for pull_request
  (never cancel default-branch builds: they become the baseline).
- permissions: contents: read.
- env: TARGUS_API_URL: ${{ vars.TARGUS_API_URL }}, which is https://<targus host>.
- one job on runs-on: macos-26 (never macos-latest: another Xcode renders differently),
  timeout-minutes: 45, with
  if: github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository
  since pull requests from forks get no secrets, and these steps:
  1. actions/checkout@v7 with fetch-depth: 0 (targus refuses shallow clones).
  2. Node setup and dependency install, as the repo does it elsewhere.
  3. For Expo apps: an id'd step computing a cache key from
     `npx @expo/fingerprint fingerprint:generate --platform ios` (its JSON "hash") plus the output of
     `xcodebuild -version` and `git hash-object scripts/build-ios-sim.sh`, written to $GITHUB_OUTPUT.
     For bare apps: in place of the fingerprint, the hash of what `git ls-files --stage` lists of every
     ios/, cpp/ and patches/ folder, *.podspec, package.json and the lockfile of the repository.
  4. actions/cache@v6 of build/Storybook.app with that key; on a miss, run scripts/build-ios-sim.sh.
  5. Always run scripts/bundle-js.sh.
  6. Capture and publish, with env TARGUS_TOKEN: ${{ secrets.TARGUS_TOKEN }}:
     npx targus run --platform ios --out visual/ios --connect-timeout 120000
     (targus creates and boots the simulator, and reads the commit, the branch and the pull request
     from GitHub Actions; use the package manager's script runner if package.json has a "targus"
     script, and then never `npx targus`).
  7. actions/upload-artifact@v7 of visual/ios with if: always(), retention-days: 7.

Adapt it to the repository:
- If the app folder is not the repository root: set defaults.run.working-directory to it, run the
  dependency install from the root, and prefix the paths that actions resolve from the root (the
  cache path and the artifact path) with the app folder.
- If the app uses a targus checkout: check out maxcwolf/targus (public) beside the repository
  with actions/checkout path: targus and ref: set to the commit the developer has tested (ask
  me for it), check this repository out into its own path so the relative path still resolves,
  and build the two packages in the checkout before the install:
  yarn workspaces focus @targus/cli @targus/react-native, then
  yarn workspace @targus/cli build and yarn workspace @targus/react-native build.

Rules: never put a token or secret value in any file; do not change other workflows; do not push.
Validate the YAML (actionlint if it is installed, otherwise a YAML parse), then run the
repository's own check command if it has one, since its linters may cover workflow files.

Finish with the file, and tell me to:
1. add the repository secret TARGUS_TOKEN and the variable TARGUS_API_URL (Settings > Secrets and
   variables > Actions), and the secret once more under Dependabot if the repository uses it;
2. check that the project's settings in targus name this repository's default branch;
3. merge the workflow to the default branch first: its first build is the baseline, no review needed;
4. open a test PR that changes one component and look for the targus/ios check.
```

</details>

After the first green run on `main`, open a pull request that changes a component: the
`targus/ios` check should say how many changes await review.
