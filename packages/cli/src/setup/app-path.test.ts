import { describe, expect, it } from 'vitest';

import { writeAppDir } from './app-dir.fake.ts';
import { findAppPath } from './app-path.ts';

const paths = async (files: Record<string, string>) => findAppPath(await writeAppDir(files));

const script = 'scripts/build-ios-sim.sh';
const config = (app: string): string => `export default { platforms: { ios: { app: ${app} } } };`;

describe('findAppPath', () => {
  it('is the usual one for an app that has neither file', async () => {
    expect(await paths({})).toEqual({
      path: 'build/Storybook.app',
      unreadIn: null,
      otherInScript: null,
    });
  });

  it.each([
    ['a TypeScript config', { 'targus.config.ts': config("'ios/build/MyApp.app'") }],
    [
      'a JSON config',
      { 'targus.config.json': '{"platforms":{"ios":{"app":"./ios/build/MyApp.app"}}}' },
    ],
    [
      'a build script, whole and not from the middle of it',
      {
        [script]: `# writes build/Other.app
cp -R build/derived/Build/Products/Release-iphonesimulator/MyApp.app ios/build/MyApp.app
echo "built ios/build/MyApp.app"`,
      },
    ],
    [
      'a config beside the APK of Android',
      {
        'targus.config.ts': `export default { platforms: {
          android: { app: 'build/app-release.apk' }, ios: { app: 'ios/build/MyApp.app' } } };`,
      },
    ],
  ])('is what %s names', async (_, files) => {
    expect(await paths(files)).toMatchObject({ path: 'ios/build/MyApp.app', unreadIn: null });
  });
});

describe('findAppPath when it cannot tell', () => {
  it('says when the two disagree, and goes by the config', async () => {
    expect(
      await paths({ 'targus.config.ts': config("'build/A.app'"), [script]: 'cp x build/B.app' }),
    ).toEqual({ path: 'build/A.app', unreadIn: null, otherInScript: 'build/B.app' });
  });

  it.each([
    ['a config that works it out', { 'targus.config.ts': config('appPath()') }, 'targus.config.ts'],
    [
      'a script that works it out',
      { [script]: 'cp -R "$out/$name.app" "build/$name.app"' },
      script,
    ],
    ['a script that writes two', { [script]: 'cp x build/A.app; cp x build/B.app' }, script],
    [
      'a path with a space',
      { 'targus.config.ts': config("'build/My App.app'") },
      'targus.config.ts',
    ],
  ])('says that it cannot read %s', async (_, files, unreadIn) => {
    expect(await paths(files)).toEqual({
      path: 'build/Storybook.app',
      unreadIn,
      otherInScript: null,
    });
  });
});
