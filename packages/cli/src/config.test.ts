import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { androidEnv, loadConfig, requireToken } from './config.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-config-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const headSha = 'e'.repeat(40);

/** The pull request `loadConfig` reads from an event file with this text. */
async function pullRequestIn(text: string) {
  const file = path.join(dir, 'event.json');
  await writeFile(file, text);
  return loadConfig({ GITHUB_EVENT_PATH: file }).ci.githubPullRequest;
}

describe('loadConfig on a GitHub Actions event', () => {
  it('reads the number and the commit of the pull request', async () => {
    const repository = { id: 1, full_name: 'example-org/example-app' };
    const pull_request = { number: 7, head: { sha: headSha, repo: repository } };

    expect(await pullRequestIn(JSON.stringify({ repository, pull_request }))).toEqual({
      ...{ number: 7, headSha },
    });
  });

  it('has none for another event, or for a file it cannot read', async () => {
    expect(await pullRequestIn(JSON.stringify({ ref: 'refs/heads/main' }))).toBeUndefined();
    expect(await pullRequestIn('not json')).toBeUndefined();
    const missing = path.join(dir, 'nope.json');
    expect(loadConfig({ GITHUB_EVENT_PATH: missing }).ci.githubPullRequest).toBeUndefined();
    expect(loadConfig({ GITHUB_EVENT_PATH: '' }).ci.githubPullRequest).toBeUndefined();
  });
});

describe('loadConfig on the token', () => {
  it('drops the white space around it', () => {
    expect(loadConfig({ TARGUS_TOKEN: ' abc\n' }).token).toBe('abc');
  });

  it.each(['abc\ndef', 'abc def', 'abc\u00a0def', 'tök'])(
    'refuses %j without printing it',
    (value) => {
      let message = '';
      try {
        loadConfig({ TARGUS_TOKEN: value });
      } catch (error) {
        message = String(error);
      }

      expect(message).toMatch(/TARGUS_TOKEN has a space, a line break or another character/);
      expect(message).not.toContain('abc');
      expect(message).not.toContain('tök');
    },
  );

  it('is needed by the commands that ask for it', () => {
    expect(requireToken(loadConfig({ TARGUS_TOKEN: 't' }))).toBe('t');
    expect(() => requireToken(loadConfig({}))).toThrow(/^TARGUS_TOKEN is not set/);
  });
});

describe('loadConfig on http', () => {
  it('takes an http address elsewhere only with TARGUS_ALLOW_HTTP', () => {
    const TARGUS_API_URL = 'http://targus.internal:8787';

    expect(() => loadConfig({ TARGUS_API_URL })).toThrow(/TARGUS_ALLOW_HTTP=1/);
    expect(loadConfig({ TARGUS_API_URL, TARGUS_ALLOW_HTTP: '1' }).apiUrl).toBe(TARGUS_API_URL);
    expect(loadConfig({ TARGUS_ALLOW_HTTP: 'true' }, { apiUrl: TARGUS_API_URL }).apiUrl).toBe(
      TARGUS_API_URL,
    );
  });
});

describe('androidEnv', () => {
  it('reads where the SDK is and which device to use, and takes empty for unset', () => {
    expect(androidEnv({ ANDROID_HOME: '/sdk', ANDROID_SERIAL: ' emulator-5554 ' })).toEqual({
      sdk: '/sdk',
      serial: 'emulator-5554',
    });
    expect(androidEnv({ ANDROID_HOME: '' })).toEqual({ sdk: undefined, serial: undefined });
  });
});
