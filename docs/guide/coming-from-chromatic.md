# Coming from Chromatic

targus does the job you know from Chromatic: it captures every story, compares it with the accepted
image, and holds a check on the pull request until somebody has approved each change. It is made for
React Native first. This page says what is the same, what is not, and what is missing.

What it says about Chromatic is from [Chromatic's documentation](https://www.chromatic.com/docs/) as of
December 2026. Its React Native support is new and moves fast, so look there too.

## In short

- **Your stories do not change.** targus reads `parameters.chromatic`, and `isChromatic()` is true in a
  web capture.
- **The capture runs in your CI**, on a Mac for iOS and on Linux for the web, not on a vendor's machines. You pay
  for that machine, there is no price per snapshot, and the Mac is the part that costs.
- **On a device targus shows more**: dark mode, larger text and whole tall stories, without extra stories
  for them.
- **On the web Chromatic does more**: other browsers, accessibility tests, and a review of a whole pull
  request.
- **Only GitHub.** A team on GitLab or Bitbucket cannot use targus.

## What is the same

| In Chromatic | In targus |
| --- | --- |
| A build for each commit, a check on the pull request | The same. One check for each platform and device: `targus/ios`, `targus/web` ([more](review.md)) |
| Approve, deny, undo, approve everything; keyboard shortcuts | [The same](review.md#the-snapshot-viewer), one by one, by component or all at once |
| 1 up, 2 up, diff, strobe, focus | The same views, and a slider |
| Baselines per branch, accepted by a merge | [The same](review.md#how-baselines-and-approvals-work), also after a [squash merge](review.md#squash-and-rebase-merges) |
| Quarantine for a flaky story | [Quarantine](review.md#flaky-stories): still captured and shown, and out of the check |
| Comments on a snapshot | [Comments](review.md#comments), which follow the pull request from build to build |
| Library, and the published Storybook | [Library](review.md#the-library), and [the published Storybook](published-storybook.md) beside the captures, when the server has it turned on |
| Modes and viewports on the web | [Modes](../reference/story-parameters.md#modes), in the same format |
| `disableSnapshot`, `delay`, `diffThreshold`, `diffIncludeAntiAliasing`, `ignoreSelectors`, `data-chromatic="ignore"` | Read as they are ([which, and where](../reference/story-parameters.md#stories-written-for-chromatic)) |
| Play functions run before the snapshot, and a failing one fails the story | [The same](play-functions.md), on the web and on a device |
| Slack, webhooks | [Notifications](notifications.md), and one comment on the pull request if you want it |

## What is different

| | Chromatic | targus |
| --- | --- | --- |
| Where it captures | On Chromatic's machines, from a Storybook or an app you upload | In your CI job, or on your laptop. targus gets the images |
| Who builds the React Native app | Its CLI, in one command, for Expo apps | You do, with the two scripts that `targus init` writes. The app is built again only when native code changed; after a change to JavaScript a second script puts it in |
| What you pay for | Snapshots | The CI minutes of the capture |
| When is a story changed | By a threshold for each pixel | By the same threshold, 0.063, and more than [20 such pixels](project-settings.md#general) |
| Only what changed | TurboSnap: git and the module graph | [`--only-changed`](only-changed.md): compares the bundled code itself, without git. On the web it needs Vite |
| Pixels on the web | Two device pixels for each CSS pixel | One. `--pixel-ratio 2` gives two |
| A story that does not hold still | The flake filter renders it several times and sets it aside by itself | The same within a run: it is [`unstable`](troubleshooting.md#a-story-is-unstable-error-or-skipped) and does not hold up the check. One that differs only from run to run is pointed out, and you decide |
| Who can review | The members of your Git organization, by the access they have to the repository, and people you invite to a project. Each has a role | Whoever is a member of the GitHub organization. There are no roles and no invitations |

## What is better on mobile

| | targus, on iOS | Chromatic, for React Native |
| --- | --- | --- |
| Dark mode | [One setting](dark-mode-and-text-sizes.md), and every story has a dark snapshot too | A story of its own for dark: modes are not there for React Native |
| Larger text | The [system's text sizes](../reference/story-parameters.md#content-sizes), up to the largest accessibility size | Not in its documentation |
| A story taller than the screen | [Captured whole](prepare-your-app.md#long-screens), and the run names what it could not show | Not in its documentation |
| Only what changed | [`--only-changed`](only-changed.md) | TurboSnap is not there for React Native |
| Status bar, clock, language, animations | Fixed: the status bar, English, UTC, and Reduce Motion on | Animations run, and `delay` waits for them. A story may be drawn behind the status bar |
| Several devices | [Any simulator type](several-devices.md) of your Xcode, iPads too, each with its own check | You choose iOS, Android or both. A choice of models is not in its documentation |
| Try it before you push | `npx targus capture`, on your Mac, without a server | The app is uploaded and captured in the cloud |

And what is better there: Chromatic captures on **hosted simulators and emulators**, so no simulator of
yours has to run, and it captures **Android** too, where targus is [in beta](android.md) and has not run on
an emulator yet.

## What is missing

If you need one of these, targus is not a replacement today:

- **Firefox, Safari and Edge.** The web is captured in Chromium only.
- **Accessibility tests.**
- **A review of a whole pull request**, with reviewers who are assigned. targus reviews build by build, and
  one approval by anybody is enough.
- **Interaction tests as a report of their own.** A play function that fails is an error of its story,
  without the list of its steps.
- **GitLab and Bitbucket**, single sign-on, roles, and reviewers from outside your GitHub organization.
- **Tests from Playwright, Cypress or Vitest.** targus captures stories only.
- **Figma**, a public API and an MCP server.
- **`pauseAnimationAtEnd`, `forcedColors`, `prefersReducedMotion` and `media`.** They are ignored. When a
  story asks for something that targus does not do, a web run ends with a warning that names the
  parameter. Reduced motion is always on.

## Move over

1. **Set targus up beside Chromatic**: the [quickstart](quickstart.md), then [CI](ci-github-actions.md). The
   two do not disturb each other. Leave Chromatic's check the required one for now.
2. **Let the default branch build once.** That is the first baseline. Approvals and history stay in
   Chromatic: they cannot be brought over.
3. **Compare the two for a week or two of pull requests.** A story that only targus calls changed is usually
   [not deterministic](prepare-your-app.md#4-make-stories-deterministic) on your CI machine.
4. **For React Native, drop the stories that exist only for dark mode**, and turn on
   [`appearances`](dark-mode-and-text-sizes.md).
5. **Make the targus checks [required](ci-github-actions.md#4-make-the-check-required)**, and remove Chromatic's step
   and its token.

### An app that is set up for Chromatic

`targus init` keeps the entry file that Chromatic's guide for React Native has you write, and makes it work
for both. In `.rnstorybook/index`:

```ts
import { view } from './storybook.requires';
import { isTargus } from '@targus/react-native';

const StorybookUIRoot = view.getStorybookUI({
  enableWebsockets: process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true',
  host: process.env.EXPO_PUBLIC_STORYBOOK_WEBSOCKET_HOST || 'localhost',
  port: parseInt(process.env.EXPO_PUBLIC_STORYBOOK_WEBSOCKET_PORT || '7007', 10),
  secured: process.env.EXPO_PUBLIC_STORYBOOK_WEBSOCKET_SECURED === 'true',
  // During a capture of targus the story is alone on the screen, too.
  onDeviceUI: !isTargus() && process.env.EXPO_PUBLIC_STORYBOOK_DISABLE_UI !== 'true',
  shouldPersistSelection: !isTargus(),
});

export default StorybookUIRoot;
```

Do not set the `..._WEBSOCKET_...` variables in the scripts that build the app for targus. Chromatic's CLI sets
them to reach its own machines, and an app with them does not connect to targus, which listens on this Mac.
For the same reason each needs a build of its own.

### The flags of `chromatic`

| `chromatic` | `targus run` |
| --- | --- |
| `--project-token`, `CHROMATIC_PROJECT_TOKEN` | `TARGUS_TOKEN` in the environment. There is no flag |
| `--storybook-build-dir`, `-d` | On the web `--storybook`, or `platforms.web.storybook` in the [config](../reference/config-file.md). For an app `--app`, or `platforms.ios.app` |
| `react-native-build`, `reactNative.iosBuildCommand` | `scripts/build-ios-sim.sh`, which is yours to change |
| `--build-script-name`, `-b` | None: build your Storybook in a step before |
| `--only-changed` | `--only-changed`, after [a short setup](only-changed.md#set-it-up) |
| `--auto-accept-changes [branch]` | `--auto-accept-changes [branch]` |
| `--exit-zero-on-changes` | Not needed: changes exit 0, and the check waits. `--exit-code-on-changes` exits 1 |
| `--exit-once-uploaded` | None: the comparison is made in the job, so there is nothing to wait for |
| `--skip` | [`targus skip`](../reference/cli.md#targus-skip), a command of its own |
| `--junit-report` | `--junit-report <file>` |
| `chromatic.config.json` | [`targus.config.ts`](../reference/config-file.md) |
