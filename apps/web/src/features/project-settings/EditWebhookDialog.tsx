import type { Webhook } from '@targus/core/browser';
import { type ReactElement, type SubmitEvent, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { TextField } from '../../components/TextField.tsx';
import { ActionError } from '../errors/index.ts';
import { EventBoxes } from './EventBoxes.tsx';
import { useEditWebhook } from './useNotifications.ts';
import { noEvents, noName } from './webhook-form.ts';

export interface WebhookDialogProps {
  readonly projectId: string;
  readonly webhook: Webhook;
  readonly onClose: () => void;
  readonly onDone: () => void;
}

/** Changes what a webhook is called and told. Its address stays: another one is another webhook. */
export function EditWebhookDialog(props: WebhookDialogProps): ReactElement {
  const { projectId, webhook, onClose, onDone } = props;
  const save = useEditWebhook(projectId, webhook.id);
  const [name, setName] = useState(webhook.name);
  const [events, setEvents] = useState(webhook.events);
  const [checked, setChecked] = useState(false);
  const close = (): void => {
    if (!save.isPending) onClose();
  };
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setChecked(true);
    if (save.isPending || name.trim() === '' || events.length === 0) return;
    save.mutate({ name: name.trim(), events }, { onSuccess: onDone });
  };
  return (
    <Dialog title={`Edit “${webhook.name}”`} onClose={close}>
      <form className="settings-form" noValidate onSubmit={submit}>
        <p className="muted">
          Messages go to <span className="mono">{webhook.maskedUrl}</span>. To send them elsewhere,
          remove it and add another.
        </p>
        <TextField
          label="Name"
          maxLength={100}
          value={name}
          readOnly={save.isPending}
          error={checked && name.trim() === '' ? noName : undefined}
          onChange={setName}
        />
        <EventBoxes
          events={events}
          disabled={save.isPending}
          error={checked && events.length === 0 ? noEvents : undefined}
          onChange={setEvents}
        />
        <ActionError what="Could not save the changes" error={save.error} />
        <div className="settings-actions">
          <Button type="submit" variant="primary" busy={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </Button>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
