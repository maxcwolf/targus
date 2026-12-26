import { TargusError } from '@targus/core';

import type { ServiceDeps } from './deps.ts';

// The link a published Storybook is read through (ADR 0052). Its pages run in a sandbox with an
// origin of their own, which sends no cookie, so the link itself is the permission: it names one
// Storybook and an expiry, and carries a signature only this server can make.

type LinkDeps = Pick<ServiceDeps, 'clock' | 'config' | 'tokens'>;

/**
 * Expiries fall on multiples of this, so that the links made within it are the same and the
 * browser's cache of the files, which is by URL, is of use.
 */
const expiryStepSeconds = 4 * 60 * 60;

/** `<storybook id>.<expiry in seconds>.<signature>`; no part can hold a dot. */
const linkToken = /^([A-Za-z0-9_-]+)\.(\d{1,12})\.([0-9a-f]{64})$/;

function signature(
  { tokens }: LinkDeps,
  secret: string,
  storybookId: string,
  expiry: string,
): Promise<string> {
  return tokens.sign(secret, `storybook-files:v1:${storybookId}.${expiry}`);
}

const nowSeconds = ({ clock }: LinkDeps) => Math.floor(clock.now().getTime() / 1000);

/** A token for the files of `storybookId`, valid for four to eight hours. Authorize first. */
export async function issueStorybookToken(
  deps: LinkDeps,
  storybookId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const secret = deps.config.sessionSecret;
  if (secret === null) throw new TargusError('not_implemented', 'SESSION_SECRET is not set');
  const step = Math.floor(nowSeconds(deps) / expiryStepSeconds);
  const expiry = (step + 2) * expiryStepSeconds;
  const signed = await signature(deps, secret, storybookId, String(expiry));
  return {
    token: `${storybookId}.${String(expiry)}.${signed}`,
    expiresAt: new Date(expiry * 1000),
  };
}

/** The Storybook `token` opens, else `not_found`. */
export async function readStorybookToken(deps: LinkDeps, token: string): Promise<string> {
  const invalid = () => new TargusError('not_found', 'this Storybook link is not valid');
  const secret = deps.config.sessionSecret;
  const [, storybookId = '', expiry = '', presented = ''] = linkToken.exec(token) ?? [];
  if (secret === null || storybookId === '') throw invalid();
  const expected = await signature(deps, secret, storybookId, expiry);
  if (!(await deps.tokens.equals(presented, expected))) throw invalid();
  if (nowSeconds(deps) >= Number(expiry)) {
    const message = 'this Storybook link has expired; open the Storybook from targus again';
    throw new TargusError('not_found', message);
  }
  return storybookId;
}
