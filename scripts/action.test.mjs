// @ts-check
// The composite GitHub Action (action.yml): the key of the cached native app decides whether an old app is
// captured, so its step and scripts/native-key.sh are run here, with Xcode and npx played by stubs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

const repoRoot = path.resolve(import.meta.dirname, '..');
const action = readFileSync(path.join(repoRoot, 'action.yml'), 'utf8');

/**
 * What the step `name` of the action runs.
 * @param {string} name
 */
function scriptOf(name) {
  const [, step = ''] = action.split(`    - name: ${name}\n`);
  const [body = ''] = step.split('\n    - name: ');
  const [, line = ''] = /^ {6}run: (.+)$/m.exec(body) ?? [];
  if (line !== '|') return line;
  const [, block = ''] = body.split('      run: |\n');
  return block.replace(/^ {8}/gm, '');
}

// In a git hook these lead to the repository of the hook, wherever a command runs.
const ofHook = ['DIR', 'WORK_TREE', 'INDEX_FILE', 'COMMON_DIR', 'OBJECT_DIRECTORY', 'PREFIX'];
const withoutHook = ofHook.flatMap((name) => ['-u', `GIT_${name}`]);

/**
 * @param {string} cwd
 * @param {readonly string[]} args
 */
function git(cwd, args) {
  const { status, stderr } = spawnSync('env', [...withoutHook, 'git', ...args], {
    cwd,
    encoding: 'utf8',
  });
  assert.equal(status, 0, stderr);
}

/** @param {Record<string, string>} files */
function directory(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'targus-action-'));
  write(root, files);
  return root;
}

/**
 * @param {string} root
 * @param {Record<string, string>} files
 */
function write(root, files) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text, { mode: 0o755 });
  }
}

const stubs = directory({
  xcodebuild: '#!/bin/sh\nprintf "Xcode 26.5\\nBuild version 17F42\\n"\n',
  npx: '#!/bin/sh\nexit 1\n',
});

/**
 * Runs `script` as GitHub runs a step with `shell: bash`.
 * @param {string} script
 * @param {string} cwd
 * @param {readonly string[]} [variables]
 */
function runStep(script, cwd, variables = []) {
  const bash = ['bash', '--noprofile', '--norc', '-eo', 'pipefail', '-c', script];
  const setPath = `PATH="${stubs}:$PATH" exec "$@"`;
  return spawnSync('env', [...withoutHook, ...variables, 'sh', '-c', setPath, 'sh', ...bash], {
    cwd,
    encoding: 'utf8',
  });
}

const bareApp = {
  'package.json': '{ "dependencies": { "react-native": "0.86.3" } }',
  'yarn.lock': '# packages',
  'scripts/build-ios-sim.sh': 'xcodebuild',
  'ios/Podfile.lock': 'PODS:',
  'ios/App/AppDelegate.swift': 'class AppDelegate {}',
  'modules/scanner/ios/Scanner.swift': 'class Scanner {}',
  'modules/scanner/Scanner.podspec': 'Pod::Spec.new',
  'patches/react-native+0.86.3.patch': '- old',
  'src/Button.tsx': 'export const Button = null;',
};

/** @param {Record<string, string>} files */
function repository(files) {
  const root = directory(files);
  git(root, ['init', '-q']);
  git(root, ['add', '.']);
  return root;
}

/** @param {string} root */
function keyOf(root) {
  const result = runStep(`bash "${path.join(repoRoot, 'scripts/native-key.sh')}"`, root);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

describe('the key of the native app', () => {
  it('has the build of Xcode', () => {
    assert.match(keyOf(repository(bareApp)), /^17F42-[0-9a-f]{40}$/);
  });

  for (const file of Object.keys(bareApp)) {
    const isNative = !file.startsWith('src/');
    it(`${isNative ? 'changes' : 'stays'} with ${file} of a bare app`, () => {
      const root = repository(bareApp);
      const before = keyOf(root);
      write(root, { [file]: 'changed' });
      git(root, ['add', '.']);

      assert.equal(keyOf(root) !== before, isNative);
    });
  }

  it('sees the native code beside an app in a monorepo', () => {
    const inMonorepo = Object.fromEntries(
      Object.entries(bareApp).map(([file, text]) => [`apps/mobile/${file}`, text]),
    );
    const root = repository({ ...inMonorepo, 'packages/map/ios/Map.swift': 'class Map {}' });
    const app = path.join(root, 'apps/mobile');
    const before = keyOf(app);
    write(root, { 'packages/map/ios/Map.swift': 'changed' });
    git(root, ['add', '.']);

    assert.notEqual(keyOf(app), before);
  });
});

describe('the steps of the action', () => {
  const output = path.join(stubs, 'output');
  const variables = [`GITHUB_ACTION_PATH=${repoRoot}`, `GITHUB_OUTPUT=${output}`];

  it('stop when the native app has no fingerprint, instead of taking an old one', () => {
    const expo = repository({ ...bareApp, 'node_modules/expo/package.json': '{}' });

    // The stub of npx fails, as @expo/fingerprint can.
    const { status } = runStep(scriptOf('Fingerprint the native app'), expo, variables);

    assert.notEqual(status, 0);
  });

  it('give the cache the key of the app', () => {
    writeFileSync(output, '');
    const root = repository(bareApp);

    const { status } = runStep(scriptOf('Fingerprint the native app'), root, variables);

    assert.equal(status, 0);
    assert.equal(readFileSync(output, 'utf8'), `key=targus-ios-${keyOf(root)}\n`);
  });

  for (const [folder, name] of [
    ['.', 'targus-ios'],
    ['apps/mobile', 'targus-ios-apps-mobile'],
    ['./apps/mobile/', 'targus-ios-apps-mobile'],
  ]) {
    it(`keep the images of ${String(folder)} as ${String(name)}, so two apps fit in one run`, () => {
      writeFileSync(output, '');
      const inputs = [`FOLDER=${String(folder)}`, 'PLATFORM=ios'];

      const { status } = runStep(scriptOf('Name the images'), repoRoot, [...variables, ...inputs]);

      assert.equal(status, 0);
      assert.equal(readFileSync(output, 'utf8'), `name=${String(name)}\n`);
    });
  }
});
