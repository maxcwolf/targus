import { describe, expect, it } from 'vitest';

import { signatureHeaders, webhookSecret } from './webhook-signature.ts';

describe('signatureHeaders', () => {
  it('signs as the published example of Standard Webhooks does', async () => {
    const headers = await signatureHeaders('whsec_plJ3nmyCDGBKInavdOK15jsl', {
      id: 'msg_loFOjxBNrRLzqYUf',
      at: new Date(1_731_705_121_000),
      body: '{"event_type":"ping","data":{"success":true}}',
    });

    expect(headers).toEqual({
      'webhook-id': 'msg_loFOjxBNrRLzqYUf',
      'webhook-timestamp': '1731705121',
      'webhook-signature': 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=',
    });
  });

  it('signs with a secret of its own making, in whole seconds', async () => {
    const secret = webhookSecret(new Uint8Array(32).fill(255));
    const headers = await signatureHeaders(secret, { id: 'msg_1', at: new Date(1999), body: 'ü' });

    expect(secret).toBe(`whsec_${'/'.repeat(42)}8=`);
    expect(headers['webhook-timestamp']).toBe('1');
    expect(headers['webhook-signature']).toMatch(/^v1,[A-Za-z0-9+/]{43}=$/);
  });
});
