import type { UseQueryResult } from '@tanstack/react-query';
import type { ListProjectTokensResponse, ProjectToken } from '@targus/core/browser';
import { type ReactElement, useEffect, useRef, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ActionError, RefetchNotice } from '../errors/index.ts';
import { PublishFromHere } from '../onboarding/index.ts';
import { NewToken } from './NewToken.tsx';
import { RevokeDialog } from './RevokeDialog.tsx';
import { SettingsSection } from './SettingsSection.tsx';
import { TokenList, type TokenListProps } from './TokenList.tsx';
import { useTokens } from './useSettings.ts';

/** The list once it is there, and until then what is keeping it. */
function Tokens(props: {
  readonly query: UseQueryResult<ListProjectTokensResponse>;
  readonly onRevoke: TokenListProps['onRevoke'];
}): ReactElement {
  const { query, onRevoke } = props;
  if (query.isPending) return <Skeleton label="Loading tokens…" rows={2} />;
  if (query.isLoadingError) {
    return (
      <ActionError
        what="Could not load the tokens"
        error={query.error}
        action={
          <Button size="small" busy={query.isFetching} onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }
  return (
    <>
      <RefetchNotice error={query.error} />
      <TokenList tokens={query.data.tokens} onRevoke={onRevoke} />
    </>
  );
}

export interface TokensSectionProps {
  readonly projectId: string;
  readonly readOnly: boolean;
}

/** The project's tokens: what CI publishes builds with. */
export function TokensSection({ projectId, readOnly }: TokensSectionProps): ReactElement {
  const tokens = useTokens(projectId);
  const [revoking, setRevoking] = useState<ProjectToken | null>(null);
  const [revoked, setRevoked] = useState<ProjectToken | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that opened the dialog is gone with the token's row.
  useEffect(() => {
    if (revoked !== null) heading.current?.focus();
  }, [revoked]);
  return (
    <SettingsSection title="Tokens" headingRef={heading}>
      <p className="muted">
        CI publishes builds with a token, as the secret <code>TARGUS_TOKEN</code>. Give each place
        that publishes a token of its own, so you can revoke one without stopping the others.
      </p>
      <p role="status" className="settings-notice">
        {revoked === null ? '' : `“${revoked.name}” is revoked.`}
      </p>
      <Tokens query={tokens} onRevoke={readOnly ? null : setRevoking} />
      <NewToken
        projectId={projectId}
        readOnly={readOnly}
        onDone={() => {
          heading.current?.focus();
        }}
      />
      <div className="settings-group">
        <h3>Publish from your own machine</h3>
        <p className="muted">
          Run these two lines first; the second waits for you to paste a token. CI needs the same
          two values: <code>TARGUS_API_URL</code> as a variable and <code>TARGUS_TOKEN</code> as a
          secret.
        </p>
        <PublishFromHere />
      </div>
      {revoking === null ? null : (
        <RevokeDialog
          projectId={projectId}
          token={revoking}
          onClose={() => {
            setRevoking(null);
          }}
          onRevoked={() => {
            setRevoking(null);
            setRevoked(revoking);
          }}
        />
      )}
    </SettingsSection>
  );
}
