import type { ReactElement } from 'react';

import { Button } from '../../components/Button.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { ActionError } from '../errors/index.ts';
import type { WebhookDialogProps } from './EditWebhookDialog.tsx';
import { useRemoveWebhook } from './useNotifications.ts';

/** Asks before targus forgets an address that nobody can read back. */
export function RemoveWebhookDialog(props: WebhookDialogProps): ReactElement {
  const { projectId, webhook, onClose, onDone } = props;
  const remove = useRemoveWebhook(projectId);
  const close = (): void => {
    if (!remove.isPending) onClose();
  };
  return (
    <Dialog title={`Remove “${webhook.name}”?`} onClose={close}>
      <div className="settings-form">
        <p>
          targus sends nothing to <span className="mono">{webhook.maskedUrl}</span> any more. To
          bring it back you need its full URL again.
        </p>
        <ActionError what="Could not remove it" error={remove.error} />
        <div className="settings-actions">
          <Button
            variant="danger"
            busy={remove.isPending}
            onClick={() => {
              remove.mutate(webhook.id, { onSuccess: onDone });
            }}
          >
            {remove.isPending ? 'Removing…' : 'Remove'}
          </Button>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
