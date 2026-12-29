import type { ProjectToken } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { formatDateTime } from '../../components/format.ts';

/** The API knows the last use to about an hour. */
export function lastUsed({ lastUsedAt }: ProjectToken): string {
  return lastUsedAt === null ? 'Never used' : `Last used around ${formatDateTime(lastUsedAt)}`;
}

function TokenRow(props: {
  readonly token: ProjectToken;
  readonly onRevoke: ((token: ProjectToken) => void) | null;
}): ReactElement {
  const { token, onRevoke } = props;
  const { name, hint, createdAt, createdBy, revokedAt } = token;
  return (
    <li className="token-row">
      <div className="token-about">
        <p>
          <span className="token-name">{name}</span>{' '}
          {hint === null ? null : (
            <span className="token-hint mono muted">
              <span aria-hidden="true">…</span>
              <span className="sr-only">ends in </span>
              {hint}
            </span>
          )}
        </p>
        <p className="token-dates">
          {revokedAt === null ? null : `Revoked ${formatDateTime(revokedAt)}. `}
          {lastUsed(token)}. Created {formatDateTime(createdAt)}
          {createdBy === null ? '' : ` by ${createdBy}`}.
        </p>
      </div>
      {onRevoke === null ? null : (
        <Button
          size="small"
          // Two tokens can have the same name.
          aria-label={`Revoke ${name}${hint === null ? '' : `, ends in ${hint}`}`}
          onClick={() => {
            onRevoke(token);
          }}
        >
          Revoke
        </Button>
      )}
    </li>
  );
}

export interface TokenListProps {
  readonly tokens: readonly ProjectToken[];
  /** Asks to revoke a token; null for a reviewer who may not. */
  readonly onRevoke: ((token: ProjectToken) => void) | null;
}

/** The tokens that work, and folded away under them those that no longer do. */
export function TokenList({ tokens, onRevoke }: TokenListProps): ReactElement {
  const live = tokens.filter((token) => token.revokedAt === null);
  const revoked = tokens.filter((token) => token.revokedAt !== null);
  return (
    <>
      {live.length === 0 ? (
        <EmptyState title="No tokens">
          <p>CI cannot publish builds without one.</p>
        </EmptyState>
      ) : (
        <ul className="token-list" aria-label="Tokens">
          {live.map((token) => (
            <TokenRow key={token.id} token={token} onRevoke={onRevoke} />
          ))}
        </ul>
      )}
      {revoked.length === 0 ? null : (
        <details className="revoked-tokens">
          <summary>Revoked tokens ({revoked.length})</summary>
          <ul className="token-list" aria-label="Revoked tokens">
            {revoked.map((token) => (
              <TokenRow key={token.id} token={token} onRevoke={null} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
