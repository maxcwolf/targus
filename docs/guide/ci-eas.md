# Run targus in EAS Workflows

> [!NOTE]
> Nobody has run this job on EAS yet. It is written from Expo's documentation, and the CLI was tried
> with the values that EAS gives it.

EAS tells a job its commit but not its branch or its pull request, and it checks out one commit without
its history. Those are the two differences from the [GitHub Actions workflow](ci-github-actions.md).

It uses the two scripts that [`targus init`](quickstart.md#1-set-the-app-up) writes, and the app and the
devices from its `targus.config.ts`. Set `TARGUS_TOKEN` (as a secret) and `TARGUS_API_URL` as
[environment variables](https://docs.expo.dev/eas/environment-variables/) of the `preview` environment. Then
save this as `.eas/workflows/targus.yml`:

```yaml
name: targus

on:
  push:
    branches: [main]
  pull_request:

jobs:
  targus_ios:
    runs_on: macos-medium
    image: sdk-57 # the SDK of your app, for the Xcode that builds it
    environment: preview
    env:
      BRANCH: ${{ github.event.pull_request.head.ref || github.ref_name }}
      PR: ${{ github.event.pull_request.number }}
    steps:
      - uses: eas/checkout
      - uses: eas/install_node_modules
      - name: Get the history, to find what to compare with
        run: git fetch --unshallow origin
      - name: Build the simulator app
        run: bash scripts/build-ios-sim.sh
      - name: Capture and publish
        run: npx targus run --platform ios --out visual/ios --connect-timeout 120000 --branch "$BRANCH" ${PR:+--pr "$PR"}
      - uses: eas/upload_artifact
        if: ${{ always() }}
        with:
          name: targus-ios
          path: visual/ios
```

- **`--branch` and `--pr`** say what EAS does not. `${PR:+...}` leaves the flag out on a push, where there is
  no pull request; without `--pr`, a build on the default branch counts as one of that branch, and is what
  pull requests are compared with.
- **`head.ref`** is the branch of the pull request: `github.event` is
  [GitHub's own payload](https://docs.expo.dev/eas/workflows/syntax/#github).
- **`git fetch --unshallow`** needs the credentials of the checkout. If it cannot read the repository, use
  a URL with a token of your own.
- **The app is built in every run** here, which takes most of the time. EAS has
  [`eas/restore_cache` and `eas/save_cache`](https://docs.expo.dev/eas/workflows/syntax/) to keep it, with
  the output of `npx @expo/fingerprint fingerprint:generate --platform ios` as the key. Then run
  `scripts/bundle-js.sh` when the app comes from the cache.
- The check on the pull request comes from the targus GitHub App, as everywhere. A pull request from a fork
  starts no run on EAS, so a check that you made required stays open there.

Until the packages are on npm, the job needs a checkout of targus beside yours: see
[CircleCI](ci-circleci.md#until-the-packages-are-on-npm) for the step.
