import { describe, expect, it } from 'vitest';

import { project as summary } from '../../test/fixtures.ts';
import { changesIn, errorsIn, fieldsOf } from './general-form.ts';

const project = {
  ...summary,
  maxDiffPixels: 12,
  prComments: false,
  createdAt: '2026-11-01T10:00:00Z',
};
const stored = fieldsOf(project);

describe('changesIn', () => {
  it('names only what differs, trimmed, and is null when nothing does', () => {
    expect(changesIn(stored, project)).toBeNull();
    expect(changesIn({ ...stored, name: `${project.name} ` }, project)).toBeNull();
    expect(changesIn({ ...stored, name: ' Shop ' }, project)).toEqual({ name: 'Shop' });
    expect(changesIn({ ...stored, defaultBranch: 'trunk', maxDiffPixels: ' 0' }, project)).toEqual({
      defaultBranch: 'trunk',
      maxDiffPixels: 0,
    });
  });

  it('goes back to the default limit when the number is taken away', () => {
    expect(changesIn({ ...stored, maxDiffPixels: '' }, project)).toEqual({ maxDiffPixels: null });
    const unset = { ...project, maxDiffPixels: null };
    expect(fieldsOf(unset).maxDiffPixels).toBe('');
    expect(changesIn(fieldsOf(unset), unset)).toBeNull();
  });
});

describe('errorsIn', () => {
  it('wants a name and a branch', () => {
    expect(errorsIn(stored)).toEqual({});
    expect(errorsIn({ ...stored, name: ' ', defaultBranch: '' })).toEqual({
      name: 'Enter a name.',
      defaultBranch: 'Enter a branch.',
    });
  });

  it('refuses what no branch can be called', () => {
    for (const defaultBranch of ['refs/heads/main', 'my branch']) {
      expect(errorsIn({ ...stored, defaultBranch })).toEqual({
        defaultBranch: 'No branch can have this name. Enter it alone, such as “main”.',
      });
    }
  });

  it.each(['', '0', ' 20 ', '100000'])('takes the pixel limit “%s”', (maxDiffPixels) => {
    expect(errorsIn({ ...stored, maxDiffPixels })).toEqual({});
  });

  it.each(['-1', '1.5', '1e3', 'many', '100001'])('refuses “%s”', (maxDiffPixels) => {
    expect(errorsIn({ ...stored, maxDiffPixels }).maxDiffPixels).toBe(
      'Enter a whole number from 0 to 100000, or nothing for the default.',
    );
  });
});
