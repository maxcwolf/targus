# Quickstart

From an app with Storybook to your first build in three commands: set the app up, build it, run
targus.

**You need:**

- For an on-device Storybook: a Mac with Xcode, and a React Native app, Expo or bare, whose
  `@storybook/react-native` 10+ already runs in the simulator.
- For a web Storybook: a Storybook that `storybook build` builds.
- Node 22.18 or later. With 22.12 to 22.17 everything works but a config in TypeScript, so `init` writes
  a `targus.config.json` there.
- A project on a targus server for the third command. To try targus without a server, use
  [`targus capture`](#without-a-server) in its place.

In a monorepo, run everything in the app's own folder, the one with its `package.json` and
`.rnstorybook/`.

> [!IMPORTANT]
> The packages are not on npm yet. Until they are, first follow
> [Install from a checkout](prepare-your-app.md#1-install-the-packages), then run the CLI as
> `yarn targus` wherever this page says `npx targus` or `npx @targus/cli`.

## 1. Set the app up

```sh
npx @targus/cli init
```

It looks at the app (Expo or bare, its Storybooks, the package manager, the CI service), lists every
file it wants to create or change, with the changed lines, and asks before it does anything:

| File | What for |
| --- | --- |
| `targus.config.ts` | What to capture, on which simulator |
| `.rnstorybook/preview.tsx` | The [`withTargus` decorator](prepare-your-app.md#2-add-the-withtargus-decorator) |
| `.rnstorybook/index.tsx` | [Capture mode](prepare-your-app.md#3-switch-storybook-into-capture-mode): the story alone on the screen, chosen by targus, during a capture only |
| `metro.config.js`, `.storybook/main.ts` | The list of bundled files, for [`--only-changed`](only-changed.md#set-it-up) if you turn it on later |
| `scripts/build-ios-sim.sh`, `scripts/bundle-js.sh` | [Build the simulator app](prepare-your-app.md#5-build-the-simulator-app), or only its JavaScript |
| `.github/workflows/targus.yml` | A check on every pull request ([guide](ci-github-actions.md)) |
| `.gitignore` | Leaves out builds and images |

It also installs the packages that are missing. A file that is there already is never replaced, so
running it again is safe. When it does not understand one of your files, it says what to add by hand.

Its output says what makes your app open Storybook when it starts. When that is
`nothing`, as in an app that has Storybook as a route, do what it asks before you build
([why](prepare-your-app.md#open-storybook-when-the-app-starts)).

## 2. Build the app

```sh
bash scripts/build-ios-sim.sh
```

The first native build takes some minutes. For a web Storybook, build that: `init` printed the command.

targus captures what was built, not your source. After a change to a story or a component, run
`bash scripts/bundle-js.sh`, which puts the current JavaScript into the same app in seconds. Build
again when native code changed, such as after adding a package. When you forget, `targus run` says which
file is newer than the app, before the capture and at the end.

## 3. Send the first build

Commit and push what `init` wrote. A build belongs to the commit you are on, and GitHub shows its check
only on a commit it has. With files that are not committed, or a commit that is not pushed, `targus run`
warns and publishes all the same.

Then point the CLI at your server, with the two lines in the settings of your project there, under
**Tokens**:

```sh
export TARGUS_API_URL=https://<targus host>
read -rs TARGUS_TOKEN && export TARGUS_TOKEN    # paste the token; it is not echoed
npx targus run
```

It finds or creates a simulator of its own, captures every story, about a second each, and publishes
the build. It prints a count per state, a review URL and what to do next. Open the URL and sign in
with GitHub to see the build.

On the default branch, the first build becomes the baseline: later builds and pull requests are
compared with it. From then on CI makes the builds of that branch, on the same iOS version as the
baseline when its Mac has it. When it does not, the run warns, and a story may look a little different
in the first build from CI: review that build once, and it is the baseline from there on.

## If something does not work

```sh
npx @targus/cli doctor
```

It checks everything a build needs, from Xcode and the simulator to the token and the git history,
and names one fix for each problem. [Troubleshooting](troubleshooting.md) has the rest.

## Without a server

`targus capture` writes the images to a folder and uploads nothing:

```sh
npx targus capture --out visual/current --limit 3
open visual/current
```

You should see three full-screen PNGs, one per story, and a `manifest.json`. An app with a
Storybook on the device and one for the web also needs `--platform ios` or `--platform web`.

## Get a project token

Ask whoever runs your targus service to create a project for your repository and to install the
targus GitHub App on its account or org. They get a token back, shown once; keep it in a password
manager or a CI secret, never in a file in the repo. Once the project exists, anyone who can push to
the repository can make more tokens in the [project's settings](project-settings.md#tokens).

On a service that has self-serve projects turned on (the `selfServeProjects` feature), you can do
this yourself: sign in to the review UI and choose **New project**. Install the targus GitHub App
on the account that owns the repository (the page links to it), choose the repository and
**Create project**. The page shows the token once. You can create a project when you are a member
of the GitHub org that owns the repository and can push to it, or the owner of a personal account.

<details>
<summary>For the targus admin: creating the project</summary>

```sh
curl -s https://<targus host>/api/admin/projects \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"githubOrg":"my-org","installationId":12345678,"repo":"my-org/my-app","name":"my-app"}'
```

`installationId` is the id of the targus GitHub App's installation on `my-org` (the number at the
end of the installation's settings URL), and `githubOrg` has to be the account it is on. It can be
`null` until the App is installed, but until then no check runs are created and **nobody can open
the project's builds**. Record the installation as soon as there is one:

```sh
curl -s https://<targus host>/api/admin/projects/installation \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"repo":"my-org/my-app","githubOrg":"my-org","installationId":12345678}'
```

`defaultBranch` is optional and defaults to `main`. The `token` field of the
response is the project token. See [apps/api/README.md](../../apps/api/README.md#github-app-setup).

</details>

## Next

- [Run it in CI](ci-github-actions.md) so every pull request gets a `targus/ios` check. There are recipes for
  [CircleCI](ci-circleci.md) and [EAS](ci-eas.md) too.
- [Capture dark mode and larger text](dark-mode-and-text-sizes.md) of the same stories.
- [Capture on several devices](several-devices.md), such as an iPhone and an iPad.
- [Make stories deterministic](prepare-your-app.md#4-make-stories-deterministic) before you trust
  the results.
- [Review changes](review.md): the review UI, and how baselines and approvals work.
- [Get told in Slack](notifications.md) or in the pull request when something waits for a review.
- [Coming from Chromatic](coming-from-chromatic.md), if your team uses it.
