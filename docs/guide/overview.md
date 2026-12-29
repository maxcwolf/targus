# What targus is

targus is visual review for a React Native app's **on-device Storybook**. On every pull request,
CI renders each story in an iOS simulator, compares the screenshot with the accepted one, and
publishes a GitHub check, `targus/ios`. The check stays pending until someone approves each
visual change in the targus review UI. When the PR merges, the approved screenshots become the new
baseline.

It answers one question on every PR: _which of our components look different now, and did
anybody mean that?_

## What you need

- A React Native app (Expo or bare) with **on-device Storybook** (`@storybook/react-native` 10 or
  later, React 19+, React Native 0.79+).
- **macOS with Xcode** and an iOS simulator, on your laptop and on the CI runner. GitHub Actions'
  hosted macOS runners work, and so do CircleCI's and a Mac of your own.
- Node 22.18 or later, or 22.12 with a [config in JSON](../reference/config-file.md#json).
- A targus **project token** for the repository, and the targus GitHub App installed on its
  account or org. Both come from whoever runs your targus service; see
  [Get a project token](quickstart.md#get-a-project-token).

iOS is the native platform this page describes. [Android](android.md) is in beta: it has not run on an
emulator yet. targus also captures
**web Storybooks** in headless Chromium, on Linux, as Chromatic does; see
[Capture a web Storybook](web.md). If you know Chromatic, [Coming from Chromatic](coming-from-chromatic.md)
says what is the same, what is not, and what is missing.

## How it works

```mermaid
sequenceDiagram
    participant CI as CI (macOS)
    participant Sim as iOS simulator
    participant API as targus service
    participant GH as GitHub
    participant You as Reviewer
    CI->>Sim: install the app, launch Storybook
    loop every story
        CI->>Sim: select the story (websocket channel)
        Sim-->>CI: rendered
        CI->>Sim: screenshot
    end
    CI->>API: open a build (git metadata, image hashes)
    API-->>CI: the baseline's hashes, images it still needs
    CI->>CI: diff against the baselines
    CI->>API: upload images and diffs, submit results
    API->>GH: check "targus/ios": 3 changes awaiting review
    You->>API: approve or deny each change in the review UI
    API->>GH: check passes (or fails on a denial)
```

1. **Capture.** `targus run` boots a simulator, installs your app built with Storybook on, and
   drives it over Storybook's websocket channel: it selects each story, waits for it to render
   and settle, and takes several screenshots to make sure it holds still. A story that is taller than the
   screen is captured whole.
2. **Compare.** It asks the targus service for the baseline (the accepted screenshot of each story as
   of the commit your branch started from), downloads only the ones whose hash differs, and diffs them
   on the CI machine. Only images the service does not already have are uploaded.
3. **Review.** The service records each story's result and creates the `targus/ios` check.
   Reviewers open the build from the check, compare old and new side by side, and approve or deny
   each change. Every decision updates the check.
4. **Accept.** When the PR merges, the build on `main` picks up the approvals automatically and
   later PRs are compared with it. Re-pushing a PR does not ask for the same review twice.

The first build on `main` has nothing to be compared with, so it becomes the baseline as it is.

## Words you will see

| Term          | Meaning                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| **build**     | every story of one commit on one device; `targus run` makes one for each device and platform               |
| **snapshot**  | one capture of a story in a build, and its state; a story captured in dark mode too has two               |
| **baseline**  | the last accepted screenshot of each story, which a new build is compared with |
| `unchanged`   | the screenshot matches the baseline (or differs by a few pixels, 20 by default)                           |
| `changed`     | it differs from the baseline: needs review                                                                 |
| `new`         | the baseline has no such story: needs review                                                               |
| `removed`     | the baseline had the story and this build does not: counted in the check, and needs review only when most stories are gone |
| `unstable`    | the story never held still, and nothing else in it changed: shown, never blocks the check, never becomes the baseline. A story without a baseline is `new` first, whether it holds still or not, and that capture is what later builds are compared with |
| `error`       | the story threw while rendering: fails the build until a later build renders it                            |
| `skipped`     | the story asked to be left out with [`parameters.targus.skip`](../reference/story-parameters.md): not captured, and it keeps its baseline. Also a story that [`--only-changed`](only-changed.md), `--filter` or `--limit` left out |
| `quarantined` | a flaky story that somebody [took out of the check](review.md#flaky-stories): still captured and shown, but it does not block |
| **check**     | `targus/ios` on the commit, a commit status that links to the build: pending while the run captures and while changes await review, green when all are approved, red on a denial or an error |

## Next

- [Quickstart](quickstart.md): your first capture on your own machine, then your first build.
- [Set up with an AI agent](../prompts/README.md): copy-paste prompts that do the setup for you.
