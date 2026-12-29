// @ts-check
// What a release relies on (ADR 0073): manifests that npm can show and install, a packer that is
// Yarn, and a commit that is a version.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { publishedPackages } from './lib/declaration-specifiers.mjs';
import { releaseVersion } from './release-ready.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..');

/**
 * A repository with the three packages at `versions`, and `changesets` that wait.
 * @param {readonly string[]} versions
 * @param {readonly string[]} [changesets]
 */
function repository(versions, changesets = []) {
  const root = mkdtempSync(path.join(tmpdir(), 'targus-release-'));
  mkdirSync(path.join(root, '.changeset'));
  for (const file of ['README.md', ...changesets]) {
    writeFileSync(path.join(root, '.changeset', file), '');
  }
  for (const [index, dir] of publishedPackages.entries()) {
    mkdirSync(path.join(root, dir), { recursive: true });
    const manifest = JSON.stringify({ version: versions[index] });
    writeFileSync(path.join(root, dir, 'package.json'), manifest);
  }
  return root;
}

describe('releaseVersion', () => {
  it('is the version that all packages have', () => {
    assert.equal(releaseVersion(repository(['1.2.0', '1.2.0', '1.2.0'])), '1.2.0');
  });

  it('refuses a commit that is not a release', () => {
    const waiting = repository(['1.2.0', '1.2.0', '1.2.0'], ['new-flag.md']);
    assert.throws(() => releaseVersion(waiting), /1 changesets are not in a version yet/);
    assert.throws(() => releaseVersion(repository(['1.2.0', '1.3.0', '1.2.0'])), /different/);
    assert.throws(() => releaseVersion(repository(['0.0.0', '0.0.0', '0.0.0'])), /no version/);
  });
});

describe('the published packages', () => {
  for (const dir of publishedPackages) {
    it(`${dir} has what npm shows`, () => {
      /** @type {unknown} */
      const parsed = JSON.parse(readFileSync(path.join(repoRoot, dir, 'package.json'), 'utf8'));
      const manifest =
        /** @type {{ description: string, license: string, engines: { node: string }, repository: { directory: string }, scripts: { prepack: string } }} */ (
          parsed
        );
      assert.ok(manifest.description.length > 20);
      assert.equal(manifest.license, 'MIT');
      assert.match(manifest.engines.node, /^>=22/);
      assert.equal(manifest.repository.directory, dir);
      assert.match(manifest.scripts.prepack, /check-packer\.mjs && yarn build$/);
      assert.ok(existsSync(path.join(repoRoot, dir, 'README.md')));
    });
  }

  it('are packed by Yarn only', () => {
    const packWith = (/** @type {string} */ agent) =>
      spawnSync(process.execPath, [path.join(repoRoot, 'scripts/check-packer.mjs')], {
        env: { npm_config_user_agent: agent },
        encoding: 'utf8',
      });
    assert.equal(packWith('yarn/4.12.0 npm/? node/v22.18.0 darwin arm64').status, 0);
    const npm = packWith('npm/11.0.0 node/v22.18.0 darwin arm64');
    assert.equal(npm.status, 1);
    assert.match(npm.stderr, /with Yarn/);
  });
});

describe('the release workflow', () => {
  const workflow = readFileSync(path.join(repoRoot, '.github/workflows/release.yml'), 'utf8');
  const [, publish = ''] = workflow.split('\n  publish:\n');

  it('starts by hand only, and rehearses without the environment that has the token', () => {
    assert.match(workflow, /\non:\n {2}workflow_dispatch:\n {4}inputs:\n/);
    assert.match(publish, /^ {4}needs: check\n {4}if: inputs\.publish\n/);
    assert.match(publish, /\n {4}environment: npm\n/);
    assert.equal(workflow.match(/environment:/g)?.length, 1);
    assert.match(workflow.replace(publish, ''), /npm publish --dry-run/);
  });

  it('asks who started it in both jobs, since one job can be started again alone', () => {
    const jobs = [workflow.replace(publish, ''), publish];

    assert.deepEqual(
      jobs.map((job) => job.match(/run: bash scripts\/check-maintainer\.sh/g)?.length),
      [1, 1],
    );
  });

  it('gives Yarn settings that Yarn knows, with provenance on', () => {
    const settings = [...publish.matchAll(/^ +(YARN_\w+): '?([^'\n]*)'?$/gm)].map(
      ([, name = '', value = '']) => `${name}=${value}`,
    );
    // Yarn colours its output on GitHub, though nobody but this test reads it.
    const { stdout } = spawnSync(
      'env',
      [...settings, 'YARN_ENABLE_COLORS=false', 'yarn', 'config', 'get', 'npmPublishProvenance'],
      { cwd: repoRoot, encoding: 'utf8' },
    );

    assert.equal(stdout.trim(), 'true');
  });
});

describe('who may release', () => {
  /**
   * The exit code for somebody with `role`, as a stub of `gh` answers.
   * @param {string} role
   * @param {string} [isDefaultBranch]
   */
  function mayRelease(role, isDefaultBranch = 'true') {
    const bin = mkdtempSync(path.join(tmpdir(), 'targus-gh-'));
    const answer = role === '' ? 'exit 1' : `echo ${role}`;
    writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\n${answer}\n`, { mode: 0o755 });
    const variables = [`ON_DEFAULT_BRANCH=${isDefaultBranch}`, 'STARTED_BY=someone'];
    const script = `PATH="${bin}:$PATH" GITHUB_REPOSITORY=my-org/my-app bash scripts/check-maintainer.sh`;
    return spawnSync('env', [...variables, 'sh', '-c', script], { cwd: repoRoot }).status;
  }

  it('is a maintainer on the default branch, and nobody when GitHub does not say', () => {
    assert.deepEqual(
      ['admin', 'maintain'].map((role) => mayRelease(role)),
      [0, 0],
    );
    assert.deepEqual(
      ['write', 'read', 'null', ''].map((role) => mayRelease(role)),
      [1, 1, 1, 1],
    );
    assert.equal(mayRelease('admin', 'false'), 1);
  });
});
