import { describe, expect, it } from 'vitest';

import { acceptsChanges } from './auto-accept.ts';

const main = { branch: 'main', trigger: 'main' } as const;
const pr = (branch: string) => ({ branch, trigger: 'pr' }) as const;

describe('acceptsChanges', () => {
  it('accepts nothing without the flag, and everything with no branch named', () => {
    expect(acceptsChanges(undefined, main, 'main')).toBe(false);
    expect([main, pr('feature/x')].map((ci) => acceptsChanges(true, ci, 'main'))).toEqual([
      true,
      true,
    ]);
    expect(acceptsChanges(true, { branch: null, trigger: 'pr' }, 'main')).toBe(false);
  });

  it('accepts on the branch it names, where * stands for any text and nothing else is special', () => {
    const on = (flag: string, branch: string) => acceptsChanges(flag, pr(branch), 'trunk');

    expect(acceptsChanges('main', main, 'main')).toBe(true);
    expect(on('renovate/*', 'renovate/react-19.x')).toBe(true);
    expect(on('renovate/*', 'feature/renovate/x')).toBe(false);
    expect(on('v1.0', 'v1x0')).toBe(false);
  });

  it('does not take a pull request from a branch called main for a build of main', () => {
    expect(acceptsChanges('main', pr('main'), 'main')).toBe(false);
  });
});
