# Config file

`targus.config.ts`, or `targus.config.json`, names the platforms a project captures and the
settings of each ([ADR 0038](../adr/0038-a-config-file-chooses-the-platforms.md),
[ADR 0039](../adr/0039-a-typed-typescript-config-file.md)). It is optional: without it the CLI
captures iOS from its flags, as it always has.

The commands that read it look for `targus.config.ts`, then `targus.config.json`, in the
directory they run in, and stop if both are there. `--config <path>` names another file, which
must exist. Relative paths in the config are relative to its file, so a run from another
directory finds them.

## TypeScript

`defineConfig` types the file, so your editor completes and checks every key:

```ts
// targus.config.ts
import { defineConfig } from '@targus/cli';

export default defineConfig({
  platforms: {
    ios: {
      app: 'build/Storybook.app',
      devices: ['iPhone 16'],
      appearance: 'light',
      bundleId: 'com.example.myapp',
    },
    web: {
      storybook: 'storybook-static',
      viewport: '1200x900',
      pixelRatio: 1,
      deviceName: 'Chrome desktop',
    },
  },
});
```

Node loads the file itself by stripping the types, which needs **Node 22.18 or later**. That
leaves out TypeScript that needs compiling, such as `enum`, which a config has no use for. The import
needs `@targus/cli` among the packages of your project: with the CLI from
[a checkout](../guide/prepare-your-app.md#1-install-the-packages) write `export default { ... }`, or JSON.
The type is also exported as `TargusConfig`, for `satisfies TargusConfig` instead of `defineConfig`.
`--config` loads `.mts`, `.js` and `.mjs` files the same way.

## JSON

The same config as JSON, for older Node or a project without TypeScript:

```json
{
  "platforms": {
    "ios": { "app": "build/Storybook.app", "devices": ["iPhone 16"] },
    "web": { "storybook": "storybook-static", "viewport": "1200x900" }
  }
}
```

`$schema` is allowed for editors and is not read.

Either way, name at least one platform, or leave `platforms` out of a file that only has
[`publish`](#publish). An unknown key is an error, so a typo is never silently ignored. Keep secrets (`TARGUS_TOKEN`) and machine-specific settings (a simulator UDID) out of the
file: they belong in the environment and in flags.

## Which platforms a run captures

1. `--platform`, when given: `ios`, `android` (beta), `web`, or several as `ios,web`.
2. Otherwise every platform the config names: iOS, then Android, then the web.
3. Otherwise the platforms the flags are for: `--storybook` is for the web, `--udid` for iOS, and `--app`
   for Android when it ends in `.apk`, else for iOS.
4. Otherwise iOS.

A flag for a platform that is then not captured, such as `--udid` with a config that names only `web`, is
an error.

`targus run` publishes each platform, and each of its [devices](#devices), as its own build with its
own check: `targus/ios`, `targus/ios (ipad)`, `targus/android`, `targus/web`. When one fails, it still publishes the
others, then exits with the first error. `targus capture` captures every device too, but one platform at
a time: with a config that names several it needs `--platform`.

A flag always wins over the config: `--app`, `--udid`, `--storybook` and the rest override the
value in the file for that run. `--device-name` names one device, so a run of several platforms
refuses it: set `deviceName` for each platform in the file instead. With both iOS and Android in the
config, `--device` captures the platform whose device it names there, and needs `--platform` for any other
device, as `--bundle-id` always does. An `--app` takes the place of the one of its own platform.

## `onlyChanged`

`true` leaves out the stories a change cannot affect, as `--only-changed` does; `'always'` does so on
the default branch too. `--no-only-changed` captures everything for one run. It is ignored with
`--from-capture`, whose stories are already captured. See
[Capture only what changed](../guide/only-changed.md), which has the setup it needs.

## `platforms.ios`

| Key          | Flag            | Meaning                                                           |
| ------------ | --------------- | ----------------------------------------------------------------- |
| `app`        | `--app`         | The simulator `.app` to install and launch.                       |
| `devices`    | `--device`      | The simulator types to capture on; see [Devices](#devices).       |
| `runtime`    | none            | Their iOS version, `26.0`; default: the one of the baseline.      |
| `udid`       | `--udid`        | A simulator of your own to capture on, in place of `devices`.     |
| `deviceName` | `--device-name` | The device recorded on the build; default: the simulator type.    |
| `appearance` | `--appearance`  | `light` or `dark`, pinned for the capture; default `light`.       |
| `appearances` | none           | Capture every story in these appearances, `["light", "dark"]`, in one run; see [Appearances](story-parameters.md#appearances). |
| `contentSizes` | none          | Capture every story at these text sizes too, `["ax5"]`; see [Content sizes](story-parameters.md#content-sizes). |
| `bundleId`   | `--bundle-id`   | The app's bundle id; default: read from the `.app`.               |
| `target`     | `--target`      | Keeps the baselines and the check of this capture apart from the platform's others; default: `dark` for a dark capture, else none. |

A story's own `appearances` or `contentSizes` takes the place of the list here.

### Devices

```ts
devices: ['iPhone 16', { name: 'iPad mini (A17 Pro)', target: 'ipad' }],
```

- A `name` is a simulator type, in upper or lower case, and is listed once. A plain string is a name.
- A `target` keeps the baselines and the check of the device apart, up to 32 lowercase letters,
  digits and dashes. Only one device may have none, and no two the same.
- `udid`, `deviceName` and `target` of `platforms.ios` are for one device, and are refused beside
  `devices`; so are `--target` and `--device-name` when the list has several.

targus finds or creates the simulators: [Several devices](../guide/several-devices.md).

## `platforms.android`

In beta: [Capture on Android](../guide/android.md) has the setup, and what is not verified.

| Key            | Flag            | Meaning                                                           |
| -------------- | --------------- | ----------------------------------------------------------------- |
| `app`          | `--app`         | The release `.apk` to install and launch.                         |
| `device`       | `--device`      | A running emulator, by its AVD name or `adb` serial; default: `ANDROID_SERIAL`, else the only one that runs. |
| `deviceName`   | `--device-name` | The device recorded on the build; default: the AVD name.          |
| `appearance`   | `--appearance`  | As for iOS.                                                       |
| `appearances`  | none            | As for iOS. Each other appearance launches the app once more.     |
| `contentSizes` | none            | As for iOS. Each size launches the app once more.                 |
| `bundleId`     | `--bundle-id`   | The application id; default: read from the APK, with the SDK's Build-Tools. |
| `target`       | `--target`      | As for iOS.                                                       |

## `platforms.web`

| Key          | Flag            | Meaning                                                          |
| ------------ | --------------- | ---------------------------------------------------------------- |
| `storybook`  | `--storybook`   | A built Storybook directory, or the `http(s)://` URL of one.     |
| `viewport`   | `--viewport`    | `WIDTHxHEIGHT` in CSS pixels; default `1200x900`.                |
| `pixelRatio` | `--pixel-ratio` | Device pixels per CSS pixel, above 0 and at most 4; default `1`. |
| `deviceName` | `--device-name` | The device recorded on the build; default: the browser version.  |
| `target`     | `--target`      | Keeps the baselines and the check of this capture apart from the platform's others; default: none. |

See [Capture a web Storybook](../guide/web.md) for what a web capture does with them.

## `publish`

| Key         | Flag                                                         | Meaning                                                  |
| ----------- | ------------------------------------------------------------ | -------------------------------------------------------- |
| `storybook` | `--storybook` of `publish`, `--publish-storybook` of `run`   | The built web Storybook directory to publish. Not a URL. |

```ts
export default defineConfig({
  publish: { storybook: 'storybook-static' },
});
```

[`targus publish`](cli.md#targus-publish) publishes it for the commit, and `targus run`
[does so too](cli.md#publishing-the-web-storybook-too) after its builds, where the directory exists.
It is separate from `platforms.web.storybook`, which is captured; `targus publish` takes that one
when this key is not there.
