import { describe, expect, it } from 'vitest';

import { baselineLine } from './baseline-note.ts';
import { fakeOutput } from './run-build-output.fake.ts';

const { request } = fakeOutput();
const onMain = { ...request, trigger: 'main' as const, prNumber: null };
const at = (digit: string) => ({ number: 4, sha: digit.repeat(40) });

describe('baselineLine', () => {
  it('names the baseline when it is the commit the branch starts from, or on the main branch', () => {
    expect(baselineLine(fakeOutput())).toBe('baseline: build #6 (bbbbbbb)');
    expect(baselineLine(fakeOutput({ request: onMain, baselineBuild: at('c') }))).toBe(
      'baseline: build #4 (ccccccc)',
    );
  });

  it('warns that an older baseline brings the changes since then into the review', () => {
    expect(baselineLine(fakeOutput({ baselineBuild: at('c') }))).toBe(
      'warning: bbbbbbb, where this branch starts, has no finished build, so it is compared with ' +
        'build #4 (ccccccc), 1 commit before it. What changed in between shows up here too: run ' +
        'targus on every push to the default branch',
    );
    const ancestors = ['d', 'e', 'c'].map((digit) => digit.repeat(40));
    const older = fakeOutput({ request: { ...request, ancestors }, baselineBuild: at('c') });
    expect(baselineLine(older)).toContain('3 commits before it');
    const olderAncestors = [...ancestors].reverse();
    const history = { ...request, ancestors: ['1', '2'].map((d) => d.repeat(40)), olderAncestors };
    const muchOlder = fakeOutput({ request: history, baselineBuild: at('e') });
    expect(baselineLine(muchOlder)).toContain('4 commits before it');
  });

  it('warns when the baseline is not in the history of the base branch', () => {
    const own = /^warning: no commit this branch starts from has a finished build, .*of its own$/;

    expect(baselineLine(fakeOutput({ baselineBuild: at('f') }))).toMatch(own);
    const unrelated = { ...request, mergeBaseSha: null, ancestors: [] };
    expect(baselineLine(fakeOutput({ request: unrelated, baselineBuild: at('f') }))).toMatch(own);
  });

  it('says so when there is no baseline, which is a warning on a pull request only', () => {
    const none = { baselineBuildId: null, baselineBuild: null };

    expect(baselineLine(fakeOutput(none))).toMatch(/^warning: there is no build to compare with/);
    expect(baselineLine(fakeOutput({ ...none, request: onMain }))).toBe('baseline: none yet');
  });

  it('says nothing when an older server does not name the baseline', () => {
    expect(baselineLine(fakeOutput({ baselineBuild: null }))).toBeNull();
  });
});
