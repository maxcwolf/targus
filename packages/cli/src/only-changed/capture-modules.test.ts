import { describe, expect, it } from 'vitest';

import { withCaptureFacts } from './capture-modules.ts';
import { fakeApp, fakeModules } from './modules.fake.ts';

const facts = { 'targus CLI': '1.0.0' };

describe('withCaptureFacts', () => {
  it('adds how the stories are captured to the list, if there is one', async () => {
    const timing = { settle: 300, stabilityGap: 150, attempts: 3 };
    const found = await withCaptureFacts(
      { modules: fakeModules(fakeApp, { vite: '8' }) },
      timing,
      facts,
    );

    expect(found).toMatchObject({
      modules: {
        parts: {
          vite: '8',
          'run:targus CLI': '1.0.0',
          'run:wait before a screenshot': '300ms, then 150ms, 3 attempts',
        },
      },
    });
    expect(await withCaptureFacts({ missing: 'none' }, timing, facts)).toEqual({ missing: 'none' });
  });
});
