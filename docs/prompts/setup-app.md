# Prompt: prepare my app for targus

Paste this into Claude Code or Codex, started in your app's repository. It has
[`targus init`](../guide/quickstart.md#1-set-the-app-up) make the changes, does what `init` leaves to you
([Prepare your app](../guide/prepare-your-app.md) explains each part), and lists the stories that will not
hold still. It asks before adding anything beyond those, and never touches a token.

<details>
<summary><strong>Prompt: Prepare my app for targus</strong> (click to open, then copy)</summary>

```text
Set up targus visual testing in this React Native app. targus captures every on-device Storybook
story in an iOS simulator: the CLI hosts Storybook's websocket channel on localhost:7007, the app
connects to it, and the CLI selects each story and screenshots it. The app is a Release simulator
build with the JavaScript bundled in. The command `targus init` makes the changes; your part is to
check them, to do what it cannot, and to find the stories that will not hold still.

"The app folder" below is the React Native app's own folder: the one with its app.json (Expo) or
ios/ folder and its own package.json. In a single-app repository that is the repository root; in
a monorepo it is a package such as apps/mobile. Run every command from it.

Step 1, look before changing anything, and tell me what you find:
- The app folder; Expo or bare React Native; the package manager.
- The Storybook config folder (usually .rnstorybook/) and the @storybook/react-native version.
  targus needs 10 or later. If it is older or missing, stop and tell me.
- What makes the app open Storybook when it starts (often process.env.EXPO_PUBLIC_STORYBOOK_ENABLED
  in App.tsx or the entry file), or that nothing does.
- The repository's own rules for changes (AGENTS.md, CONTRIBUTING, its check command).

Step 2, get the CLI. Run `npm view @targus/cli version`.
- If it prints a version, the CLI is `npx @targus/cli` until init has installed it, then `npx targus`.
- If it answers E404, the packages are not published yet. Do not run `npx targus`: npx would run
  whatever has that name. Look for a targus checkout beside this repository (../targus from the
  repository root). If there is none, tell me, skip to step 4, and stop after it. If there is one, ask me
  before using it. If I agree:
  - build it if packages/cli/dist is missing: in the checkout, `yarn install`, then
    `yarn workspace @targus/cli build && yarn workspace @targus/react-native build`;
  - add "@targus/react-native": "portal:<path>/packages/react-native" (Yarn; npm: "file:...") to
    devDependencies, where <path> is the checkout relative to the app folder's package.json, add the
    script "targus": "node <path>/packages/cli/dist/bin.js", and install;
  - in the app's metro.config.js, after `config` is created and before it is exported or wrapped, add
    the targus package to config.watchFolders and a config.resolver.resolveRequest that resolves
    'react' and 'react/*' imported from inside the package as if imported from the app folder (keep
    and call any existing resolveRequest). Find the package with
    path.resolve(fs.realpathSync(require.resolve('@targus/react-native')), '../..').
  The CLI is then `yarn targus` (npm: `npm run targus --`).

Step 3, set the app up:
1. Run `targus init` with that CLI, without a terminal: it prints every file it would create or change
   with the changed lines, writes nothing, and exits 1 for that reason. Show me the plan and say whether anything in it looks
   wrong for this app. Wait for my yes.
2. Run it again with --yes.
3. Do what it lists under "You have to do this yourself". If it says that nothing opens Storybook when
   the app starts, show me the change to the entry file first, since it is the app's.
4. Read the changed .rnstorybook/preview.tsx: withTargus has to be last in `decorators`, except that a
   decorator that renders nothing until it has loaded something (fonts, translations) goes after it. One
   that calls Appearance.setColorScheme goes before it. If one does both, propose to make two of it.
5. If App.tsx or the entry file imports both the app and Storybook, tell me that `--only-changed` will
   capture everything until the app is kept out of the Storybook bundle. Do not change it now.

Step 4, find stories that will not render the same twice. Do not change them; list each one with
the file, the reason and a proposed fix:
- the current date or time ("today", relative times): propose freezing the clock in
  preview.tsx when isTargus() from '@targus/react-native' is true, for example with the mockdate
  package;
- random values, generated ids, faker data: propose fixed values;
- remote images or network data: propose local fixtures;
- a theme that follows the device's light or dark setting needs no fix, since targus captures
  in light mode; if the app follows the system's dark mode, say that
  platforms.ios.appearances: ['light', 'dark'] in the targus config captures every story in both;
- animations that loop forever (spinners, shimmers): propose
  parameters: { targus: { skip: true } } on the story; if the repository already marks such
  stories (for example a tag such as 'skip-visual'), say so and propose the same stories;
- animations that play once: propose parameters: { targus: { delay: <ms> } }, 0 to 10000.
Ask me before adding any dependency, mockdate included.

Rules:
- Never create, request, print or write a TARGUS_TOKEN or any other credential.
- Do not edit story files or components in this task.
- Do not run the Xcode build unless I ask: it takes several minutes.
- Run the repository's own check command if it has one, and tell me about any failure the
  changes caused.

Finish with: the check (or type check) result, every file that changed, the exact commands to
build and capture three stories, run from the app folder:
  bash scripts/build-ios-sim.sh
  npx targus capture --out visual/current --limit 3
(`yarn targus` instead of `npx targus` with a checkout), and anything you could not verify. If you
stopped early, say at which step and why.
```

</details>

**What to expect:** a short report of what it found, a handful of changed files, and a list of
stories to make deterministic. Then build and capture with the commands it prints, or ask it to
run them. The [first capture prompt](first-capture.md) does that part.
