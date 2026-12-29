# Publish your web Storybook

The captures show how each story looked. A published Storybook lets a reviewer use it: open the story
live in the review UI, change its controls, and compare it with the capture of the device.

It is optional, and it never decides a check. For a React Native app the live story is rendered by
`react-native-web`, in the reviewer's browser. It is a preview of the component, not of the device.

## What you need

- A server with the `publishedStorybook` feature on. It is off by default; whoever runs the server adds
  `publishedStorybook=on` to [`FEATURES`](../../apps/api/README.md#feature-flags).
- `@targus/cli` in the project, as a dev dependency ([Quickstart](quickstart.md#1-set-the-app-up)). It is
  not on npm yet; until it is, [install it from a checkout](prepare-your-app.md#1-install-the-packages),
  and write `yarn targus` for `npx targus`.
- A Storybook 7 or later that `storybook build` can build. A web project has one. For a React
  Native app, add one as below.

## A web Storybook for a React Native app

The web Storybook lives beside the on-device one and reads the same story files.

1. Install it, in the versions that fit your app:

   ```sh
   yarn add react-native-web@^0.21 react-dom@$(node -p "require('react/package.json').version")
   yarn add -D vite @storybook/react-native-web-vite@$(node -p "require('storybook/package.json').version")
   ```

   The versions matter. `react-dom` works only with the very same version of `react`, which React Native
   chooses for you. The framework has to be of the same version as `storybook`, which the on-device
   Storybook has already installed, and does not accept `react-native-web` 0.22 yet. Do the same again
   when you upgrade React Native or Storybook.

2. Add `.storybook/main.ts`, with the same `stories` as `.rnstorybook/main.ts`:

   ```ts
   import type { StorybookConfig } from '@storybook/react-native-web-vite';

   const config: StorybookConfig = {
     stories: ['../src/**/*.stories.@(ts|tsx)'],
     framework: { name: '@storybook/react-native-web-vite', options: {} },
   };

   export default config;
   ```

3. Add `.storybook/preview.tsx` with the decorators the stories need, the ones for your theme for
   instance. Import them from the file that `.rnstorybook/preview.tsx` takes them from, so that the two
   cannot drift apart:

   ```tsx
   import type { Preview } from '@storybook/react-native-web-vite';
   import { withTheme } from '../src/storybook/decorators';

   const preview: Preview = {
     decorators: [withTheme],
     // No padding of Storybook's own, as on the device.
     parameters: { layout: 'fullscreen' },
   };

   export default preview;
   ```

4. Look at it with `yarn storybook dev -p 6006`. Fonts that the native app embeds have to be loaded
   with `@font-face`, and a native module without a web version needs a stand-in.

## Publish it

```sh
yarn storybook build --output-dir storybook-static
TARGUS_TOKEN=... TARGUS_API_URL=https://<targus host> npx targus publish
```

The last line it prints is the address to open. All flags are in the
[CLI reference](../reference/cli.md#targus-publish).

In CI, publish from a job of its own. It needs no simulator, so it can run on Linux while the macOS
job captures. The two meet at the commit:

```yaml
jobs:
  publish-storybook:
    # A pull request from a fork gets no secrets, so there is no token to publish with.
    if: github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    env:
      TARGUS_API_URL: https://<targus host>
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: corepack enable
      - run: yarn install --immutable
      - run: yarn storybook build --output-dir storybook-static
      - run: npx targus publish
        env:
          TARGUS_TOKEN: ${{ secrets.TARGUS_TOKEN }}
```

Run it on pushes to the default branch too: its Storybook is what the library shows. A job that
already [captures the web Storybook](web.md) needs no second one; let `targus run`
[publish it as well](../reference/cli.md#publishing-the-web-storybook-too).

## Use it

Open **Library** and a story. Beside **Captures** there are now:

- **Interactive**: the story, live, on a screen of the size of your device. **Controls** changes its
  args; nothing you change is saved.
- **Compare**: the capture and the live story side by side.

**Open full Storybook** shows all of it, with its own sidebar and addons. A line under the story says
which commit the Storybook is of, and which the captures are of when that is another one. If your app has a
dark mode, the live story follows the one of your own system, and the line says so when the capture is of
the other one. A story without a capture on the platform and target you are looking at is listed under **Not captured here**. It opens
live, with a line that says so and links to the platforms that did capture it.

## What does not work in it

The Storybook is a page that somebody with your project token uploaded, so it runs in a sandbox that
keeps it away from the reviewer's session and from the rest of targus
([ADR 0052](../adr/0052-published-storybooks-run-in-a-sandbox.md)). Inside:

- Service workers do not run, so neither does Mock Service Worker. Mock the request in the story.
- There are no cookies and no IndexedDB. `localStorage` works, and is empty again after a reload.
- A request to a server of yours comes from the origin `null`, without cookies. The server has to allow
  any origin.
- A story cannot open a window, start a download, or take the reader to another page of the tab.

## Who can see it, and for how long

Only signed-in members of the project's GitHub org, like everything else in the project. The files
themselves are read by a link that works for up to eight hours, so somebody who has just left the org
can still have the Storybook open for that long.

Storybooks are deleted after 90 days, unless the server
[sets another time](../../apps/api/README.md#jobs). The newest one of the default branch is always kept.

It needs https, except on `localhost`, and Safari 16.4 or another browser as new.
[Troubleshooting](troubleshooting.md#the-storybook-is-not-published) has the messages of `targus publish`.
