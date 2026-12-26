import { describe, expect, it } from 'vitest';

import { webCryptoTokens } from './token.adapter.ts';

describe('webCryptoTokens', () => {
  it('generates distinct 48-character url-safe tokens', () => {
    const tokens = new Set(Array.from({ length: 20 }, () => webCryptoTokens.generate()));

    expect(tokens.size).toBe(20);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{48}$/);
  });

  it('generates webhook secrets the way Standard Webhooks writes them', () => {
    const secrets = [webCryptoTokens.webhookSecret(), webCryptoTokens.webhookSecret()];

    expect(secrets[0]).not.toBe(secrets[1]);
    for (const secret of secrets) {
      expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]+=*$/);
      expect(atob(secret.slice('whsec_'.length)).length).toBeGreaterThanOrEqual(24);
    }
  });

  it('hashes with sha256 hex', async () => {
    expect(await webCryptoTokens.hash('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('compares secrets', async () => {
    expect(await webCryptoTokens.equals('secret', 'secret')).toBe(true);
    expect(await webCryptoTokens.equals('secret', 'secreT')).toBe(false);
    expect(await webCryptoTokens.equals('short', 'much longer secret')).toBe(false);
  });

  it('signs with hmac-sha256 hex', async () => {
    // RFC 4231, test case 2.
    expect(await webCryptoTokens.sign('Jefe', 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
  });
});
