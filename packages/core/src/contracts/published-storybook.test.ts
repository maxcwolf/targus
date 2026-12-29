import { describe, expect, it } from 'vitest';

import {
  GetStorybookQuery,
  maxProjectFileBytes,
  maxStorybookFiles,
  PublishStorybookRequest,
  StorybookFilePath,
  StorybookIndex,
} from './published-storybook.ts';

const hash = 'a'.repeat(64);
const file = (path: string, size = 10) => ({ path, hash, size });
const files = [file('index.json'), file('iframe.html')];
const request = {
  sha: 'a'.repeat(40),
  branch: 'main',
  prNumber: null,
  storybookVersion: '10.0.0',
  files,
};
const accepts = (overrides: object) =>
  PublishStorybookRequest.safeParse({ ...request, ...overrides }).success;

describe('StorybookFilePath', () => {
  it.each(['iframe.html', 'assets/index-B[1].js', 'a b/%2e%2e/c.js', '...', 'a..b/.hidden'])(
    'takes %j',
    (path) => {
      expect(StorybookFilePath.safeParse(path).success).toBe(true);
    },
  );

  it.each([
    '',
    '/etc/passwd',
    '../secret',
    'a/../../b',
    'a/./b',
    'a//b',
    'a/',
    '..',
    'a\\..\\b',
    'a\u0000.js',
    'a\n.js',
    'a\u0085.js',
    'x'.repeat(513),
  ])('refuses %j', (path) => {
    expect(StorybookFilePath.safeParse(path).success).toBe(false);
  });
});

describe('PublishStorybookRequest', () => {
  it('takes a Storybook with its two required files', () => {
    expect(PublishStorybookRequest.parse(request)).toEqual(request);
  });

  it('refuses a directory without index.json or iframe.html', () => {
    expect(accepts({ files: [file('index.json')] })).toBe(false);
    expect(accepts({ files: [file('iframe.html')] })).toBe(false);
    expect(accepts({ files: [] })).toBe(false);
  });

  it('refuses a path listed twice', () => {
    expect(accepts({ files: [...files, file('iframe.html')] })).toBe(false);
  });

  it('bounds the number of files, the size of each and the size of all', () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => file(`f${String(i)}`));
    expect(accepts({ files: [...files, ...many(maxStorybookFiles - 2)] })).toBe(true);
    expect(accepts({ files: [...files, ...many(maxStorybookFiles - 1)] })).toBe(false);
    expect(accepts({ files: [...files, file('big', maxProjectFileBytes)] })).toBe(true);
    expect(accepts({ files: [...files, file('big', maxProjectFileBytes + 1)] })).toBe(false);
    const large = many(6).map((entry) => ({ ...entry, size: maxProjectFileBytes }));
    expect(accepts({ files: [file('index.json', 0), file('iframe.html', 0), ...large] })).toBe(
      true,
    );
    expect(accepts({ files: [...files, ...large] })).toBe(false);
  });
});

describe('GetStorybookQuery', () => {
  it('needs a sha or a branch', () => {
    expect(GetStorybookQuery.safeParse({}).success).toBe(false);
    expect(GetStorybookQuery.safeParse({ branch: 'main' }).success).toBe(true);
    expect(GetStorybookQuery.safeParse({ sha: 'b'.repeat(40) }).success).toBe(true);
    expect(GetStorybookQuery.safeParse({ sha: 'HEAD' }).success).toBe(false);
  });
});

describe('StorybookIndex', () => {
  it('keeps the docs entries with their type', () => {
    const index = {
      entries: {
        'button--docs': { id: 'button--docs', title: 'Button', name: 'Docs', type: 'docs' },
        'button--primary': { id: 'button--primary', title: 'Button', name: 'Primary' },
      },
    };
    expect(StorybookIndex.parse({ v: 5, ...index })).toEqual(index);
  });
});
