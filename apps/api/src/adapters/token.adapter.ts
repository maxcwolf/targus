import { hmacSha256Hex, sha256Hex } from '../lib/sha256.ts';
import { webhookSecret } from '../lib/webhook-signature.ts';

/** Bearer tokens and signatures. Only the SHA-256 of a project token is stored. */
export interface Tokens {
  /** A new 48-character url-safe token (36 random bytes, base64url). */
  generate(): string;
  /** A new secret that signs the messages of a webhook. */
  webhookSecret(): string;
  /** Lowercase hex SHA-256 of the token. */
  hash(token: string): Promise<string>;
  /** Compare two secrets in time that does not depend on where they differ. */
  equals(presented: string, expected: string): Promise<boolean>;
  /**
   * Lowercase hex HMAC-SHA256 of `message`. One secret signs several kinds of things, so a message
   * starts with what it is for, and a signature of one kind is worth nothing as another.
   */
  sign(secret: string, message: string): Promise<string>;
}

function base64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** XOR-fold two equal-length strings, so the comparison never short-circuits. */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

export const webCryptoTokens: Tokens = {
  generate: () => base64Url(crypto.getRandomValues(new Uint8Array(36))),
  webhookSecret: () => webhookSecret(crypto.getRandomValues(new Uint8Array(32))),
  hash: (token) => sha256Hex(token),
  // Hashing first makes both sides the same length, so length leaks nothing either.
  equals: async (presented, expected) =>
    constantTimeEqual(await sha256Hex(presented), await sha256Hex(expected)),
  sign: (secret, message) => hmacSha256Hex(secret, message),
};
