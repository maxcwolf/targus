# @targus/cli

Visual review for Storybook, on a device and on the web. The `targus` command captures every story of
a React Native app in the iOS simulator, or of a web Storybook in Chromium, compares each with the one
that was accepted, and publishes what changed for your team to review. The check on the pull request
turns green when somebody has approved it.

```sh
npx @targus/cli init     # sets the app up: shows every change, and asks first
npx targus doctor        # says what is missing for a build, with one fix for each problem
npx targus capture --out visual/current   # captures the stories into a folder, without a server
npx targus run           # captures, compares and publishes a build; this is what CI runs
```

It needs Node 22.12 or later (22.18 for a config in TypeScript), and a Mac with Xcode for the iOS simulator. A web Storybook can be
captured on Linux too.

- [Quickstart](https://github.com/maxcwolf/targus/blob/main/docs/guide/quickstart.md)
- [Coming from Chromatic](https://github.com/maxcwolf/targus/blob/main/docs/guide/coming-from-chromatic.md)
- [Run it in CI](https://github.com/maxcwolf/targus/blob/main/docs/guide/ci-github-actions.md)
- [Every command and flag](https://github.com/maxcwolf/targus/blob/main/docs/reference/cli.md)
- [Troubleshooting](https://github.com/maxcwolf/targus/blob/main/docs/guide/troubleshooting.md)

An app also needs [`@targus/react-native`](https://github.com/maxcwolf/targus/tree/main/packages/react-native#readme)
in its on-device Storybook. `targus init` installs it.

## License

[MIT](https://github.com/maxcwolf/targus/blob/main/LICENSE)
