import type { ProjectToken } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Button } from '../../components/Button.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { ActionError } from '../errors/index.ts';
import { lastUsed } from './TokenList.tsx';
import { useRevokeToken } from './useSettings.ts';

export interface RevokeDialogProps {
  readonly projectId: string;
  readonly token: ProjectToken;
  readonly onClose: () => void;
  readonly onRevoked: () => void;
}

/** Asks before a token stops working, saying what stops with it. */
export function RevokeDialog(props: RevokeDialogProps): ReactElement {
  const { projectId, token, onClose, onRevoked } = props;
  const revoke = useRevokeToken(projectId);
  const close = (): void => {
    if (!revoke.isPending) onClose();
  };
  return (
    <Dialog title={`Revoke “${token.name}”?`} onClose={close}>
      <div className="settings-form">
        <p>
          CI jobs that use this token can no longer publish builds, from this moment on. A revoked
          token cannot be brought back.
        </p>
        <p className="muted">
          {/* Two tokens can have the same name. */}
          {token.hint === null ? '' : `Ends in ${token.hint}. `}
          {lastUsed(token)}.
        </p>
        <ActionError what="Could not revoke the token" error={revoke.error} />
        <div className="settings-actions">
          <Button
            variant="danger"
            busy={revoke.isPending}
            onClick={() => {
              revoke.mutate(token.id, { onSuccess: onRevoked });
            }}
          >
            {revoke.isPending ? 'Revoking…' : 'Revoke token'}
          </Button>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
