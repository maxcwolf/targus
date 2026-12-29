import {
  type CreateWebhookResponse,
  deliveryErrorText,
  maxWebhooks,
  type Webhook,
  type WebhookKind,
} from '@targus/core/browser';
import { type ReactElement, type ReactNode, useId, useRef, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { ActionError } from '../errors/index.ts';
import { AddWebhookDialog } from './AddWebhookDialog.tsx';
import { EditWebhookDialog } from './EditWebhookDialog.tsx';
import { NewSecret } from './NewSecret.tsx';
import { RemoveWebhookDialog } from './RemoveWebhookDialog.tsx';
import { useTestWebhook } from './useNotifications.ts';
import { type WebhookActions, WebhookList } from './WebhookList.tsx';

export interface WebhookGroupProps {
  readonly projectId: string;
  readonly kind: WebhookKind;
  readonly title: string;
  readonly addLabel: string;
  /** Every webhook of the project, of the other kind too. */
  readonly all: readonly Webhook[];
  readonly readOnly: boolean;
  /** What such webhooks are for. */
  readonly children: ReactNode;
}

/** What is open over the list. */
type Open =
  { readonly dialog: 'add' } | { readonly dialog: 'edit' | 'remove'; readonly webhook: Webhook };

/** A test message, and in a sentence how the last one went. */
function useTest(projectId: string, say: (notice: string) => void) {
  const test = useTestWebhook(projectId);
  const send = ({ id, name }: Webhook): void => {
    if (test.isPending) return;
    say('');
    test.mutate(id, {
      onSuccess: ({ webhook: { lastDelivery } }) => {
        say(
          lastDelivery?.ok === true
            ? `Sent a test message to “${name}”.`
            : `The test message did not reach “${name}”. ${deliveryErrorText(lastDelivery?.code ?? '')}`,
        );
      },
    });
  };
  return { send, error: test.error, testing: test.isPending ? test.variables : null };
}

/** What is open, what was just said and the new secret, and what a reviewer can do about them. */
function useGroup(projectId: string) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [notice, setNotice] = useState('');
  const [fresh, setFresh] = useState<CreateWebhookResponse | null>(null);
  const { send, error, testing } = useTest(projectId, setNotice);
  const actions: WebhookActions = {
    onTest: send,
    onEdit: (webhook) => {
      setOpen({ dialog: 'edit', webhook });
    },
    onRemove: (webhook) => {
      setOpen({ dialog: 'remove', webhook });
    },
  };
  const onAdded = (added: CreateWebhookResponse): void => {
    setOpen(null);
    if (added.secret === null) setNotice(`Sent a test message to “${added.webhook.name}”.`);
    else setFresh(added);
  };
  // What had focus is gone by then: the row that was removed, or the panel of the secret.
  const onRemoved = ({ name, id }: Webhook): void => {
    setOpen(null);
    setNotice(`“${name}” is removed.`);
    if (fresh?.webhook.id === id) setFresh(null);
    heading.current?.focus();
  };
  const onStored = (): void => {
    setFresh(null);
    heading.current?.focus();
  };
  return {
    ...{ heading, open, setOpen, notice, fresh, error, testing },
    ...{ actions, onAdded, onRemoved, onStored },
  };
}

type Group = ReturnType<typeof useGroup>;

function OpenDialog(props: {
  readonly projectId: string;
  readonly kind: WebhookKind;
  readonly another: boolean;
  readonly group: Group;
}): ReactElement | null {
  const { projectId, kind, another, group } = props;
  const { open, setOpen, onAdded, onRemoved } = group;
  const onClose = (): void => {
    setOpen(null);
  };
  if (open === null) return null;
  if (open.dialog === 'add') {
    return <AddWebhookDialog {...{ projectId, kind, another, onClose, onAdded }} />;
  }
  const { dialog, webhook } = open;
  if (dialog === 'edit') {
    return <EditWebhookDialog {...{ projectId, webhook, onClose }} onDone={onClose} />;
  }
  return (
    <RemoveWebhookDialog
      {...{ projectId, webhook, onClose }}
      onDone={() => {
        onRemoved(webhook);
      }}
    />
  );
}

/** The button to add one, or why there cannot be another. */
function AddButton(props: {
  readonly label: string;
  readonly full: boolean;
  readonly onAdd: () => void;
}): ReactElement {
  if (!props.full) return <Button onClick={props.onAdd}>{props.label}</Button>;
  return (
    <p className="muted">
      A project can have {maxWebhooks} Slack channels and webhooks. Remove one to add another.
    </p>
  );
}

/** The webhooks of one kind, and adding one. */
export function WebhookGroup(props: WebhookGroupProps): ReactElement {
  const { projectId, kind, title, addLabel, all, readOnly, children } = props;
  const id = useId();
  const group = useGroup(projectId);
  const { heading, notice, fresh, testing, actions } = group;
  const webhooks = all.filter((webhook) => webhook.kind === kind);
  return (
    <section className="settings-group" aria-labelledby={id}>
      <h3 id={id} ref={heading} tabIndex={-1}>
        {title}
      </h3>
      <p className="muted">{children}</p>
      <p role="status" className="webhook-notice">
        {notice}
      </p>
      <ActionError what="Could not send a test message" error={group.error} />
      <WebhookList
        label={title}
        webhooks={webhooks}
        testing={testing}
        actions={readOnly ? null : actions}
      />
      {fresh?.secret == null ? null : (
        <NewSecret
          name={fresh.webhook.name}
          secret={fresh.secret}
          testing={testing !== null}
          onTest={() => {
            actions.onTest(fresh.webhook);
          }}
          onDone={group.onStored}
        />
      )}
      {readOnly || fresh !== null ? null : (
        <AddButton
          label={addLabel}
          full={all.length >= maxWebhooks}
          onAdd={() => {
            group.setOpen({ dialog: 'add' });
          }}
        />
      )}
      <OpenDialog {...{ projectId, kind, group }} another={webhooks.length > 0} />
    </section>
  );
}
