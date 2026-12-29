# Capture a web Storybook

targus captures a built web Storybook as well as an on-device one. Each story opens alone in
headless Chromium, cropped to what it drew. The capture is diffed against the web baselines
and published as a web build with its own `targus/web` check. A project can capture iOS, web or
both; see [Native, web or both](#native-web-or-both).

Stories written for Chromatic work as they are: targus reads `parameters.chromatic`, and
`isChromatic()` is true in a capture. A setting targus does not support is named in a warning at the
end of the run. See [Story parameters](../reference/story-parameters.md#stories-written-for-chromatic).

## What you need

- A Storybook 7 or later that `storybook build` can build. An Expo app's stories rendered with
  `@storybook/react-native-web-vite` work, and so does any React web Storybook.
- `playwright-core` in the project that runs targus. It is an optional peer dependency of the
  CLI, loaded only for web captures:

  ```sh
  yarn add -D playwright-core
  ```

  With the CLI from [a checkout](prepare-your-app.md#1-install-the-packages) the checkout's own
  `playwright-core` is used, so take Chromium, and the image in CI, for the version in its
  `packages/cli/package.json`.

- Chromium for that `playwright-core` version. In CI, run in the
  `mcr.microsoft.com/playwright` image of the same version, which has it already. On your own
  machine:

  ```sh
  npx playwright-core install chromium
  ```

## Capture on your own machine

Build the Storybook, then capture it. `--storybook` takes the build directory, which targus
serves on a local port, or the URL of a Storybook that is already served:

```sh
yarn storybook build --output-dir storybook-static
npx targus capture --platform web --storybook storybook-static --out visual/web
```

The capture writes one PNG per story and a `manifest.json`, as a simulator capture does. Open a
few PNGs to check the crop. Compare two captures offline with
[`targus compare`](../reference/cli.md#targus-compare).

## What a capture is

- **One story per page.** Each story opens as `iframe.html?id=<story id>` in a new page, with
  nothing else on it and nothing left over from another story: no cookies, no storage. A story that
  hangs or crashes costs only itself.
- **Taken when the story is ready.** targus waits for Storybook's render event (a play function has
  run by then), web fonts, images, lazy ones included, and until the network has been quiet for
  150 ms. An image or a font that does not arrive within `--render-timeout` is an error that names
  it. Other requests are waited for up to 5 seconds, since some never end.
- **Cropped to what the story drew.** The screenshot is the bounding box of `#storybook-root`,
  however tall, together with anything the story put elsewhere on the page, such as a menu or a
  tooltip in a portal. Of a list that scrolls, it shows what is on screen, and the end of the run and
  the snapshot's page say that there is more: give the list more height in the story to capture it all.
  When something has a fixed position, such as a dialog, the capture shows the whole viewport too. A story that renders nothing is captured as the whole viewport. A positioned
  element inside the root that sticks out of it is cut off: give the story a decorator with room for
  it.
- **Errors are errors.** A story that throws, before or after it has rendered, is an `error` with
  the message, never a picture of Storybook's error page.
- **A fixed browser.** The viewport is 1200x900 CSS pixels at pixel ratio 1 unless
  `--viewport` and `--pixel-ratio` say otherwise. The page prefers reduced motion and a light
  colour scheme, in `en-US` and UTC, so the same story renders the same pixels on every run.
- **The device name is the browser.** A web build records `chromium <version>` as its device,
  unless `--device-name` names it. Pin the `playwright-core` version, and the Playwright image in
  CI: another Chromium can move text by a pixel and show every story as changed.

A story that renders differently each time (a clock, a random id, an endless animation) is
`unstable`. Fix it as on a device; see
[Make stories deterministic](prepare-your-app.md#4-make-stories-deterministic), or skip it with
`parameters.targus.skip`.

The same build can be [published](published-storybook.md), for reviewers to use the stories live beside
their captures.

## Several stories at a time

targus captures several stories at once: half as many as the machine has processors, from 2 to 8.
`--concurrency` sets another number. The result does not depend on it. If stories come out
`unstable` on a small CI runner, try a lower one.

## Leave part of a story out of the comparison

Mark an element whose content is different every time, such as a map or a third-party widget, and
the area it covers is not compared:

```tsx
<div data-targus="ignore">
  <LiveMap />
</div>
```

`data-chromatic="ignore"`, the class `chromatic-ignore` and `parameters.chromatic.ignoreSelectors`
do the same. The area still counts towards the size of the capture, so give the element a fixed
size.

## Modes

A story can be captured in several sets of globals, a dark theme or a narrow viewport for
instance, each as its own snapshot with its own baseline. See
[Modes](../reference/story-parameters.md#modes). A device captures
the modes of `parameters.targus` too, with their globals only.

## Run it in GitHub Actions

A web job runs on Linux, in the Playwright image of the `playwright-core` version the project
pins. Add it next to the iOS job of [Run targus in GitHub Actions](ci-github-actions.md), or use
it alone:

```yaml
jobs:
  visual-web:
    runs-on: ubuntu-24.04
    # A pull request from a fork gets no secrets, so there is no token to publish with.
    if: github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository
    # The same version as playwright-core in package.json.
    container: mcr.microsoft.com/playwright:v1.64.1-noble
    timeout-minutes: 20
    env:
      TARGUS_API_URL: https://<targus host>
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0 # targus run needs the history to find the merge base with main
      # The container runs as root on a checkout the runner owns.
      - run: git config --global --add safe.directory "$GITHUB_WORKSPACE"
      - run: corepack enable
      - run: yarn install --immutable
      - run: yarn storybook build --output-dir storybook-static

      - name: Capture and publish
        env:
          TARGUS_TOKEN: ${{ secrets.TARGUS_TOKEN }}
        run: |
          npx targus run \
            --platform web \
            --storybook storybook-static \
            --out visual/web
```

`TARGUS_API_URL`, the secret and `fetch-depth: 0` are there for the same reasons as in the iOS job.
The web build reports the `targus/web` check; make it required like `targus/ios`.

## Native, web or both

A `targus.config.ts` (or `targus.config.json`) at the root of the project names the platforms it
captures and the settings of each, so `targus run` with no platform flags captures and publishes
every one of them, each as its own build:

```ts
import { defineConfig } from '@targus/cli';

export default defineConfig({
  platforms: {
    ios: { app: 'build/Storybook.app', devices: ['iPhone 16'] },
    web: { storybook: 'storybook-static', viewport: '1200x900' },
  },
});
```

`--platform ios`, `--platform web` or `--platform ios,web` picks some of them for one run, which
is how a CI workflow runs each platform in its own job. Without a config file, `targus run`
captures iOS, as it always has. Every key is in the
[config file reference](../reference/config-file.md).
