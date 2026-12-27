import path from 'node:path';

import type { DetectedApp } from './detect-app.ts';
import { openingVariable } from './opening.ts';
import { maskCode } from './source-text.ts';

/** Where the scripts put the simulator app: one name for every app, whatever its scheme is. */
export const builtApp = 'build/Storybook.app';
export const buildScriptPath = 'scripts/build-ios-sim.sh';
export const bundleScriptPath = 'scripts/bundle-js.sh';

/** Whether the Metro config sets the address of Storybook's channel, which may not be this Mac's. */
export const setsChannelAddress = ({ metro }: DetectedApp): boolean =>
  metro !== null && /\bwebsockets\b/.test(maskCode(metro.text));

/** The variables the bundle is made with, in both scripts, or the two would differ. */
export function bundleVariables(app: DetectedApp): Readonly<Record<string, string>> {
  const { switches, openedBy } = app.opening;
  return {
    ...switches,
    ...(openedBy === null ? { [openingVariable(app.isExpo)]: 'true' } : {}),
    STORYBOOK_SERVER: 'false',
    // targus listens on this Mac only, and Storybook would write its network address into the app.
    ...(setsChannelAddress(app)
      ? { STORYBOOK_WS_HOST: 'localhost', STORYBOOK_WS_PORT: '7007' }
      : {}),
  };
}

const environment = (app: DetectedApp): string =>
  [
    '# What makes the app open its Storybook, and Storybook leave port 7007 to targus.',
    ...Object.entries(bundleVariables(app)).map(([name, value]) => `export ${name}=${value}`),
  ].join('\n');

const installPods = '(cd ios && pod install)';

/** Expo's own project is made anew, and one the team keeps is never replaced. */
const nativeProject = ({ isExpo }: DetectedApp): string =>
  isExpo
    ? `# An ios/ folder that git ignores is Expo's: it is made again, with what is native in the app now.
# One that you commit is yours: only its pods are installed.
is_generated() {
  git check-ignore -q ios 2> /dev/null && ! git ls-files --error-unmatch ios > /dev/null 2>&1
}
if [ ! -d ios ] || is_generated; then
  EXPO_NO_GIT_STATUS=1 npx expo prebuild --platform ios
else
  ${installPods}
fi`
    : installPods;

/**
 * Builds the native app for the simulator, with the JavaScript in it. Not with Xcode's own bundling
 * step: that compiles for Hermes, and in an app with two versions of `hermes-compiler` it takes the
 * wrong one and the app stops at launch.
 */
export function buildScript(app: DetectedApp, appPath: string): string {
  const folders = [...new Set(['build', path.posix.dirname(appPath)])];
  return `#!/usr/bin/env bash
# Builds ${appPath}, the app targus captures: a Release build for the iOS simulator with
# Storybook and the JavaScript in it. Run it again when native code changed, such as after adding a
# package with some; for a change to JavaScript, ${bundleScriptPath} takes seconds.
set -euo pipefail
cd "$(dirname "$0")/.."

${environment(app)}
export LANG=en_US.UTF-8
# ${bundleScriptPath} makes the bundle, at the end, so every capture gets it in the same way.
export SKIP_BUNDLING=1

${nativeProject(app)}
workspace=$(ls -d ios/*.xcworkspace | head -n 1)
name=$(basename "$workspace" .xcworkspace)

mkdir -p ${folders.join(' ')}
echo "building $name for the simulator, which can take 10 minutes; the log is build/xcodebuild.log"
xcodebuild \\
  -workspace "$workspace" \\
  -scheme "$name" \\
  -configuration Release \\
  -sdk iphonesimulator \\
  -destination 'generic/platform=iOS Simulator' \\
  -derivedDataPath build/derived \\
  ONLY_ACTIVE_ARCH=YES ARCHS="$(uname -m)" COMPILER_INDEX_STORE_ENABLE=NO \\
  build > build/xcodebuild.log 2>&1 || {
  echo "the build failed: see build/xcodebuild.log" >&2
  grep -E '(error|fatal):' build/xcodebuild.log | sort -u | head -n 20 >&2 || true
  exit 1
}

rm -rf ${appPath}
cp -R "build/derived/Build/Products/Release-iphonesimulator/$name.app" ${appPath}
bash ${bundleScriptPath}
`;
}

/** Makes the JavaScript bundle and puts it into the app that is already built. */
export function bundleScript(app: DetectedApp, appPath: string): string {
  const bundle = app.isExpo
    ? `entry=$(node -e "require('expo/scripts/resolveAppEntry')" "$PWD" ios relative | tail -n 1)
npx expo export:embed --platform ios --dev false --entry-file "$entry" \\`
    : `npx react-native bundle --platform ios --dev false --entry-file ${app.packageJson.main ?? 'index.js'} \\`;
  return `#!/usr/bin/env bash
# Bundles the JavaScript and puts it into ${appPath}.
set -euo pipefail
cd "$(dirname "$0")/.."

app=${appPath}
[ -d "$app" ] || { echo "$app is not built: run ${buildScriptPath} first" >&2; exit 1; }

${environment(app)}

rm -rf build/bundle && mkdir -p build/bundle/assets
${bundle}
  --bundle-output build/bundle/main.jsbundle --assets-dest build/bundle/assets

cp build/bundle/main.jsbundle "$app/main.jsbundle"
cp -R build/bundle/assets/. "$app/"
echo "$app has the current JavaScript"
`;
}
