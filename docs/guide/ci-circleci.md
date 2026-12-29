# Run targus in CircleCI

> [!NOTE]
> Nobody has run this job in CircleCI yet. Its steps are those of the
> [GitHub Actions workflow](ci-github-actions.md), which has run, and the CLI was tried with the variables
> that CircleCI sets.

It uses the two scripts that [`targus init`](quickstart.md#1-set-the-app-up) writes,
`scripts/build-ios-sim.sh` and `scripts/bundle-js.sh`, and the app and the devices from its
`targus.config.ts`.

Put `TARGUS_TOKEN` and `TARGUS_API_URL` in a context named `targus`. Then, for an Expo app that uses npm:

```yaml
version: 2.1

jobs:
  targus-ios:
    macos:
      xcode: "26.6" # one that builds your app, see below
    resource_class: m4pro.medium
    steps:
      - checkout # with the full history, which targus needs
      - run: npm ci
      - run:
          name: Fingerprint the native app
          command: |
            npx @expo/fingerprint fingerprint:generate --platform ios |
              node -p 'JSON.parse(fs.readFileSync(0, "utf8")).hash' > .native-key
            xcodebuild -version >> .native-key
            git hash-object scripts/build-ios-sim.sh >> .native-key
      - restore_cache:
          keys:
            - targus-ios-{{ checksum ".native-key" }}
      - run:
          name: Build the simulator app when native code changed
          command: '[ -d build/Storybook.app ] || bash scripts/build-ios-sim.sh'
      - save_cache:
          key: targus-ios-{{ checksum ".native-key" }}
          paths:
            - build/Storybook.app
      - run:
          name: Put the current JavaScript into the app
          command: bash scripts/bundle-js.sh
      - run:
          name: Capture and publish
          command: |
            npx targus run --platform ios --out visual/ios --connect-timeout 120000 \
              --junit-report test-results/targus.xml
      - store_test_results:
          path: test-results
      - store_artifacts:
          path: visual/ios

workflows:
  targus:
    jobs:
      - targus-ios:
          context: targus
```

- **Xcode.** Take a version that [your Expo SDK
  supports](https://github.com/expo/fyi/blob/main/expo-sdk-xcode-compatibility.md) and that
  [CircleCI has](https://circleci.com/docs/guides/test/testing-ios/), and stay on it: another one can draw
  every story a little differently. An Xcode that is too old for the SDK fails
  [inside a dependency](troubleshooting.md#the-xcode-build-fails-inside-a-dependency).
- **The iOS version** is that of the baseline as long as the image has it
  ([more](several-devices.md#the-ios-version)).
- **A bare app** has no Expo fingerprint. In place of the first two lines of that command, list what is
  native in the app and in the packages beside it, with the name of your lockfile:

  ```sh
  git ls-files --stage -- ':(top,glob)**/ios/**' ':(top,glob)**/cpp/**' ':(top)*.podspec' \
    ':(top,glob)**/patches/**' ':(top)*react-native.config.*' ':(top)*package.json' \
    ':(top)*package-lock.json' > .native-key
  ```

- **The Tests tab** shows the stories, from the JUnit report. A change that waits for a review is a failed
  test there, but does not fail the job.
- **Only pull requests.** When the project builds every push, a branch without a pull request gets a build
  too, and its check. That is harmless.
- **The default branch** gets builds of its own, also while a pull request is open from it, such as one
  from `develop` to `main` for a release.
- **Pull requests from forks** get no secrets, unless the project is set to pass them, which would show the
  token to anybody. Without the token the job fails.

## A web Storybook

It needs no Mac. The image has Chromium; take the one with the version of `playwright-core` in your
`package.json`:

```yaml
  targus-web:
    docker:
      - image: mcr.microsoft.com/playwright:v1.64.1-noble
    steps:
      - checkout
      - run: npm ci
      - run: npx storybook build
      - run: npx targus run --platform web --out visual/web
      - store_artifacts:
          path: visual/web
```

## Until the packages are on npm

The job needs a checkout of targus beside yours, as in
[GitHub Actions](ci-github-actions.md#until-the-packages-are-on-npm). In CircleCI, clone it in the first
step, at a commit you have tested:

```yaml
      - run:
          name: Get targus
          command: |
            git clone https://github.com/maxcwolf/targus.git ../targus
            cd ../targus && git checkout <a tested targus commit>
            corepack enable
            yarn workspaces focus @targus/cli @targus/react-native
            yarn workspace @targus/cli build && yarn workspace @targus/react-native build
```

and run the CLI as `yarn targus`, or `npm run targus --`, never as `npx targus`.
