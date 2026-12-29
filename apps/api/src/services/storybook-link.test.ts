import { describe, expect, it } from 'vitest';

import { createTestDeps, testConfig } from '../../test/support/in-memory.ts';
import { webCryptoTokens } from '../adapters/token.adapter.ts';
import { issueStorybookToken, readStorybookToken } from './storybook-link.ts';

const hours = (count: number) => count * 60 * 60 * 1000;
const at = (iso: string) => {
  const deps = createTestDeps();
  return { ...deps, clock: { now: () => new Date(iso) } };
};
const start = '2026-01-01T08:00:00.000Z';
const from = (ms: number) => at(new Date(Date.parse(start) + ms).toISOString());
const notValid = { code: 'not_found', message: 'this Storybook link is not valid' };

describe('a Storybook token', () => {
  it('is valid until it expires, four to eight hours after it was made', async () => {
    const { token, expiresAt } = await issueStorybookToken(from(0), 'sb-1');

    expect(expiresAt.toISOString()).toBe('2026-01-01T16:00:00.000Z');
    expect(await readStorybookToken(from(0), token)).toBe('sb-1');
    expect(await readStorybookToken(from(hours(8) - 1), token)).toBe('sb-1');
    await expect(readStorybookToken(from(hours(8)), token)).rejects.toMatchObject({
      code: 'not_found',
      message: 'this Storybook link has expired; open the Storybook from targus again',
    });
  });

  it('is the same for four hours, so that the browser can cache the files', async () => {
    const first = await issueStorybookToken(from(0), 'sb-1');
    const last = await issueStorybookToken(from(hours(4) - 1), 'sb-1');
    const next = await issueStorybookToken(from(hours(4)), 'sb-1');

    expect(last).toEqual(first);
    expect(next.expiresAt.getTime() - first.expiresAt.getTime()).toBe(hours(4));
  });
});

describe('a Storybook token that was not issued as it is', () => {
  it('is refused when any part of it was changed', async () => {
    const deps = from(0);
    const [id = '', expiry = '', signature = ''] = (
      await issueStorybookToken(deps, 'sb-1')
    ).token.split('.');
    const flipped = signature.startsWith('0') ? '1' : '0';

    for (const forged of [
      '',
      id,
      `${id}.${expiry}`,
      `${id}.${expiry}.`,
      `sb-2.${expiry}.${signature}`,
      `${id}.${String(Number(expiry) + 1)}.${signature}`,
      `${id}.0${expiry}.${signature}`,
      `${id}.${expiry}.${flipped}${signature.slice(1)}`,
      `${id}.${expiry}.${signature.toUpperCase()}`,
      `${id}.${expiry}.${signature}0`,
      `${id}.${expiry}.${signature}\n`,
      `${id}.1e99.${signature}`,
    ]) {
      await expect(readStorybookToken(deps, forged)).rejects.toMatchObject(notValid);
    }
  });

  it('is worth nothing under another secret, or as another kind of signature', async () => {
    const deps = from(0);
    const { token } = await issueStorybookToken(deps, 'sb-1');
    const [, expiry = ''] = token.split('.');
    const bare = await webCryptoTokens.sign('session-secret', `sb-1.${expiry}`);

    const rotated = { ...deps, config: { ...testConfig, sessionSecret: 'another-secret' } };
    await expect(readStorybookToken(rotated, token)).rejects.toMatchObject(notValid);
    await expect(readStorybookToken(deps, `sb-1.${expiry}.${bare}`)).rejects.toMatchObject(
      notValid,
    );
  });

  it('cannot be made or read without SESSION_SECRET', async () => {
    const deps = from(0);
    const { token } = await issueStorybookToken(deps, 'sb-1');
    const unset = { ...deps, config: { ...testConfig, sessionSecret: null } };

    await expect(issueStorybookToken(unset, 'sb-1')).rejects.toMatchObject({
      code: 'not_implemented',
    });
    await expect(readStorybookToken(unset, token)).rejects.toMatchObject(notValid);
  });
});
