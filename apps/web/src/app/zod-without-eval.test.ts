import { expect, it } from 'vitest';
import { z } from 'zod';

it('keeps zod from trying eval, which the page is not allowed', async () => {
  expect(z.config().jitless).not.toBe(true);

  await import('./zod-without-eval.ts');

  expect(z.config().jitless).toBe(true);
});
