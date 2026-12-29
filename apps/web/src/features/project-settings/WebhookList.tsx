import { deliveryErrorText, type Webhook, webhookEventLabels } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { formatDateTime } from '../../components/format.ts';
import { MoreIcon } from '../../components/icons.tsx';
import { Menu, MenuItem } from '../../components/Menu.tsx';

/** What a reviewer may do with a webhook. */
export interface WebhookActions {
  readonly onTest: (webhook: Webhook) => void;
  readonly onEdit: (webhook: Webhook) => void;
  readonly onRemove: (webhook: Webhook) => void;
}

function LastDelivery({ lastDelivery }: Pick<Webhook, 'lastDelivery'>): ReactElement {
  if (lastDelivery === null) return <>Nothing sent yet.</>;
  const { ok, code, at } = lastDelivery;
  if (ok) return <>Last message sent {formatDateTime(at)}.</>;
  return (
    <span className="webhook-failed">
      Last message failed {formatDateTime(at)}: {deliveryErrorText(code ?? '')}
    </span>
  );
}

function WebhookRow(props: {
  readonly webhook: Webhook;
  readonly testing: boolean;
  /** Null for a reviewer who may only read. */
  readonly actions: WebhookActions | null;
}): ReactElement {
  const { webhook, testing, actions } = props;
  const { name, maskedUrl, events, lastDelivery } = webhook;
  // One that nobody named has its host for a name, which is not said twice.
  const isHost = maskedUrl.startsWith(name);
  const address = isHost ? maskedUrl.slice(name.length) : maskedUrl;
  return (
    <li className="token-row">
      <div className="token-about">
        <p>
          <span className="token-name">{name}</span>
          {isHost ? null : ' '}
          {address === '' ? null : <span className="mono muted webhook-url">{address}</span>}
        </p>
        <p className="token-dates">{events.map((event) => webhookEventLabels[event]).join(', ')}</p>
        <p className="token-dates">
          {testing ? 'Sending a test message…' : <LastDelivery lastDelivery={lastDelivery} />}
        </p>
      </div>
      {actions === null ? null : (
        <Menu label={`Actions for ${isHost ? maskedUrl : name}`} trigger={<MoreIcon />}>
          <MenuItem
            onSelect={() => {
              actions.onTest(webhook);
            }}
          >
            Send test
          </MenuItem>
          <MenuItem
            onSelect={() => {
              actions.onEdit(webhook);
            }}
          >
            Edit
          </MenuItem>
          <MenuItem
            onSelect={() => {
              actions.onRemove(webhook);
            }}
          >
            Remove
          </MenuItem>
        </Menu>
      )}
    </li>
  );
}

/** Where messages go, and how the last one got there. */
export function WebhookList(props: {
  readonly label: string;
  readonly webhooks: readonly Webhook[];
  /** The id of the webhook a test message is on its way to. */
  readonly testing: string | null;
  readonly actions: WebhookActions | null;
}): ReactElement | null {
  const { label, webhooks, testing, actions } = props;
  if (webhooks.length === 0) return null;
  return (
    <ul className="token-list" aria-label={label}>
      {webhooks.map((webhook) => (
        <WebhookRow
          key={webhook.id}
          webhook={webhook}
          testing={testing === webhook.id}
          actions={actions}
        />
      ))}
    </ul>
  );
}
