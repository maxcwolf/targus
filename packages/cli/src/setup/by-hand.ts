import { defaultPort } from '../adapters/simulators.adapter.ts';
import type { AppFile } from './app-files.ts';
import type { AppPath } from './app-path.ts';
import { channelOptions } from './capture-mode.ts';
import { guides } from './guides.ts';
import { buildScriptPath, bundleScriptPath } from './ios-scripts.ts';
import { howToOpen } from './opening.ts';

// What `targus init` leaves to the user, each with the exact thing to write.

export const decoratorByHand = `add withTargus last in the preview's decorators:
import { withTargus } from '@targus/react-native';
decorators: [/* yours, */ withTargus],`;

export const captureModeByHand = `give getStorybookUI these options:
import { isTargus } from '@targus/react-native';
onDeviceUI: !isTargus(), enableWebsockets: isTargus(), shouldPersistSelection: !isTargus()`;

export const metroListByHand = `only for \`targus run --only-changed\`, wrap the whole exported config:
const { withTargusMetro } = require('@targus/react-native/metro');
module.exports = withTargusMetro(/* what it exports now */);`;

export const webListByHand = `only for \`targus run --only-changed\`, add the addon '@targus/cli':
addons: [/* yours, */ '@targus/cli'],`;

export const androidByHand = `Android (beta): ${guides}/android.md shows how to open the
channel there, build the APK and add the CI job`;

export const platformByHand = `the new config names two platforms, and \`targus run\` captures both:
pass --platform ios or --platform web in a job that is for one of them`;

export function openingByHand(isExpo: boolean, configDir: string): string {
  return `nothing was found that opens Storybook when the app starts, and targus captures only that.
If something does, set what it needs in ${buildScriptPath} and
${bundleScriptPath}. If nothing does, ${howToOpen(isExpo, configDir)}
See ${guides}/prepare-your-app.md#open-storybook-when-the-app-starts`;
}

/** A channel address in the entry file, which wins over everything targus can set. */
export function channelByHand({ path: file, text }: AppFile): string[] {
  const { port = null, host = null } = channelOptions(text) ?? {};
  return [
    ...(host === null
      ? []
      : [`${file}: remove host: ${host}, since targus listens on localhost only`]),
    ...(port === null || port === defaultPort
      ? []
      : [`${file}: remove port: ${port}, or pass --port ${port} to targus, in the CI job too`]),
  ];
}

/** Where the config, the scripts of the user and those of init do not agree on the built app. */
export function appPathByHand(
  { path: app, unreadIn, otherInScript }: AppPath,
  isNew: { readonly build: boolean; readonly bundle: boolean },
): string[] {
  if (otherInScript !== null) {
    return [
      `${buildScriptPath}: it writes ${otherInScript}, and the targus config names ${app}: ` +
        'make them the same',
    ];
  }
  const isReadByNone =
    unreadIn !== null && (isNew.build || isNew.bundle || unreadIn === buildScriptPath);
  const ownBundle = isNew.build && !isNew.bundle;
  return [
    ...(isReadByNone
      ? [`${unreadIn}: make sure that the built app it names is ${app}, as in the other files`]
      : []),
    ...(ownBundle
      ? [
          `${bundleScriptPath}: ${buildScriptPath} runs it: it has to put the JavaScript into ${app}`,
        ]
      : []),
  ];
}
