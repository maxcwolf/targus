# Several devices

Review the same stories on an iPhone and an iPad, or on a small and a large phone, in one command
and one CI job. Each device gets a build, baselines and a check of its own.

## Name the devices

```ts
// targus.config.ts
import { defineConfig } from '@targus/cli';

export default defineConfig({
  platforms: {
    ios: {
      app: 'build/Storybook.app',
      devices: ['iPhone 16', { name: 'iPad mini (A17 Pro)', target: 'ipad' }],
    },
  },
});
```

`npx targus run` then captures both, one after the other:

```
capturing iPhone 16 (iOS 26.0), then iPad mini (A17 Pro) (iOS 26.0)
creating simulator "targus iPhone 16 (iOS 26.0)" (first time only, takes a minute or two)
[iPhone 16] 12/93 ui-button--primary render=10ms total=1402ms
...
iPhone 16            build #41  3 changes to review  https://<targus host>/builds/a1
iPad mini (A17 Pro)  build #42  no visual changes    https://<targus host>/builds/a2
```

- A **name** is a simulator type, as `xcrun simctl list devicetypes` prints it. targus creates the
  simulator and uses it again the next time.
- A **target** names the check: `targus/ios (ipad)`. One device may go without, and keeps
  `targus/ios`. The others need one, and it is what their baselines are kept by: the order of the
  list, or another iPad model under the same target, does not lose them.

The same type can be listed once.

> [!NOTE]
> An iPad shows an app that is only built for iPhone in a small window, so targus refuses it. Set
> `ios.supportsTablet` in `app.json` (Expo) or the target's devices in Xcode, and rebuild.

## In CI

Nothing changes in the job. Make each check required in the branch protection rule: `targus/ios`
and `targus/ios (ipad)`. Take the rule away again when a device leaves the list, or it waits for ever.

**The pull request that adds a device** shows every story of it as new, because there is nothing to
compare them with yet, and so do branches cut before it was merged. Add a device in a pull request
of its own: once it is merged, the first build on the default branch is the baseline.

**When one device fails**, the others are still published, the check of the one that failed turns
red and the job fails. The log ends with what to do about it:

```
1 of 2 devices failed
To run it alone, add --device ipad to the same command
```

`--device` takes a target or a name from the config, or any simulator type when the config lists no
devices: `npx targus run --device "iPhone 16" --app build/Storybook.app`.

## The iOS version

Another iOS version draws text and shadows a little differently, in every story. So targus captures
on the version **the baseline was captured on**, also after the CI image got a newer one, and on the
newest installed when there is no baseline.

To move to a new version, set it, and review the pull request that does:

```ts
ios: { app: 'build/Storybook.app', devices: ['iPhone 16'], runtime: 'iOS 26.2' },
```

When the Mac no longer has the baseline's version, targus uses the newest and says so.

## Faster: several simulators at once

```sh
npx targus run --simulators 2
```

captures two devices at once. With one device, or with more simulators than devices, it shares the
stories of a device: one simulator for every 40 stories. Each has to start first, so it pays off the
more stories there are: with 90 stories, two simulators took two minutes where one took three.

One at a time is the default because a busy Mac makes captures slow and unstable. Reckon with four
processor cores and 4 GB of memory for each simulator; GitHub's standard macOS runners have room for one. A
new simulator keeps the Mac busy for the first few minutes, so on a machine that starts empty for
every job, more simulators can take longer than one.

## Capture and publish apart

`targus capture` captures the same devices and uploads nothing. Each gets a directory in `--out`, here
`visual/current/ios` and `visual/current/ios-ipad`. Publish all of them later, or one:

```sh
npx targus capture --out visual/current
npx targus run --from-capture visual/current
npx targus run --from-capture visual/current/ios-ipad
```

It works offline, so it cannot ask which iOS version the baseline has, and takes the newest: set
`runtime` when you work this way. A new capture replaces the one that was in the directory.

## The simulators targus creates

They are called `targus <type> (<iOS version>)`, with ` #2` and so on for more of the same, and
` port <n>` for a run with another `--port`. targus shuts down those it started, also after Ctrl-C,
and never touches your own. Each takes 1 to 2 GB of disk. The captured app stays installed on them, and
they keep the settings of the capture, such as Reduce Motion and a caret that does not blink: the next
run sets them again anyway. Only a simulator of your own gets its settings back. To delete them:

```sh
xcrun simctl list devices | grep 'targus '
xcrun simctl delete <udid>
```

To capture on a simulator you look after yourself, pass `--udid <udid>`, or `--udid booted` for the only
one that is on, together with `--device` when the config has several devices. It is one simulator, so
`--simulators` does not go with it.
