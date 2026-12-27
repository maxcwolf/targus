---
'@targus/cli': minor
---

Add `targus init` and `targus doctor`. `init` finds out what the app is (Expo or bare, its
Storybooks, what opens them, the package manager, the CI service), shows every file it wants to create
or change, and asks before it installs the packages and writes the targus config, the decorator, capture
mode, the two build scripts and the GitHub Actions workflow. It never replaces a file, and never deletes
an `ios/` folder that you commit. `doctor` checks everything a build needs, from Xcode to the token, and
names one fix for each problem. `targus run` now warns when the built app or Storybook is older than the
source, and when the simulator you chose has an iOS version that does not launch the app. Loading
`targus.config.ts` no longer prints Node's advice to add `"type": "module"`, which breaks a React Native
app.
