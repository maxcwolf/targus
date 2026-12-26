import { describe, expect, it } from 'vitest';

import {
  ConnectInstallationRequest,
  CreateProjectTokenRequest,
  maxAllowedDiffPixels,
  UpdateProjectRequest,
} from './project-settings.ts';

const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('UpdateProjectRequest', () => {
  it('takes any of the settings, and null for the default pixel limit', () => {
    expect(UpdateProjectRequest.parse({ name: ' Shop ' })).toEqual({ name: 'Shop' });
    const all = { name: 'Shop', defaultBranch: 'main', maxDiffPixels: null, prComments: true };
    expect(UpdateProjectRequest.parse(all)).toEqual(all);
  });

  it.each([
    ['nothing', {}],
    ['only undefined', { name: undefined }],
    ['a setting there is not', { name: 'Shop', repo: 'acme/other' }],
    ['a blank name', { name: ' ' }],
    ['a negative limit', { maxDiffPixels: -1 }],
    ['a fraction of a pixel', { maxDiffPixels: 0.5 }],
    ['a limit that lets everything pass', { maxDiffPixels: maxAllowedDiffPixels + 1 }],
  ])('refuses %s', (_, value) => {
    expect(accepts(UpdateProjectRequest, value)).toBe(false);
  });
});

describe('a default branch', () => {
  const settable = (defaultBranch: string) => accepts(UpdateProjectRequest, { defaultBranch });

  it.each(['main', ' trunk ', 'release/2.0', 'feat/#12-login', 'origin/main', 'größe', 'a.b'])(
    'may be “%s”',
    (branch) => {
      expect(settable(branch)).toBe(true);
    },
  );

  // What `git check-ref-format --branch` refuses, and a ref pasted whole.
  it.each([
    ...['', ' ', 'my branch', 'a..b', 'a~1', 'a^', 'a:b', 'a?', 'a*', 'a[b', 'a\\b', 'a@{1}'],
    ...['-x', '/a', 'a/', 'a//b', '.a', 'a/.b', 'a.', 'a.lock', 'a.lock/b', '@', 'HEAD', 'a\tb'],
    ...['refs/heads/main', 'x'.repeat(256)],
  ])('cannot be “%s”', (branch) => {
    expect(settable(branch)).toBe(false);
  });
});

describe('CreateProjectTokenRequest', () => {
  it('needs a name of at most 100 characters', () => {
    expect(CreateProjectTokenRequest.parse({ name: ' CI ' })).toEqual({ name: 'CI' });
    for (const name of ['', ' ', 'x'.repeat(101)]) {
      expect(accepts(CreateProjectTokenRequest, { name })).toBe(false);
    }
  });
});

describe('ConnectInstallationRequest', () => {
  it('needs the repository, the account and the installation id', () => {
    const request = { repo: 'acme/app', githubOrg: 'acme', installationId: 7 };
    expect(ConnectInstallationRequest.parse(request)).toEqual(request);
    expect(accepts(ConnectInstallationRequest, { ...request, installationId: 0 })).toBe(false);
    expect(accepts(ConnectInstallationRequest, { ...request, githubOrg: undefined })).toBe(false);
  });
});
