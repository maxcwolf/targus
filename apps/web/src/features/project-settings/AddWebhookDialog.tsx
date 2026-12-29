import type { CreateWebhookResponse, WebhookKind } from '@targus/core/browser';
import { type ReactElement, type SubmitEvent, useEffect, useRef, useState } from 'react';

import { ApiRequestError } from '../../api-client/index.ts';
import { Button } from '../../components/Button.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { TextField } from '../../components/TextField.tsx';
import { ActionError } from '../errors/index.ts';
import { EventBoxes } from './EventBoxes.tsx';
import { SlackSteps } from './SlackSteps.tsx';
import { useAddWebhook } from './useNotifications.ts';
import {
  errorsIn,
  nameOf,
  newWebhook,
  requestOf,
  type WebhookErrors,
  type WebhookFields,
} from './webhook-form.ts';

const texts = {
  slack: {
    title: 'Add a Slack channel',
    url: 'Webhook URL',
    placeholder: 'https://hooks.slack.com/services/…',
    namePlaceholder: '#design-review',
    add: 'Add channel',
    adding: 'Sending a test message…',
  },
  generic: {
    title: 'Add a webhook',
    url: 'URL',
    placeholder: 'https://',
    namePlaceholder: undefined,
    add: 'Add webhook',
    adding: 'Adding…',
  },
} as const;

/** What the server has against the address, such as that Slack does not know it. */
const refusalOf = (error: Error | null): string | undefined =>
  error instanceof ApiRequestError && error.code === 'bad_request' ? error.message : undefined;

export interface AddWebhookDialogProps {
  readonly projectId: string;
  readonly kind: WebhookKind;
  /** Whether the project has one of this kind already. */
  readonly another: boolean;
  readonly onClose: () => void;
  readonly onAdded: (added: CreateWebhookResponse) => void;
}

/** What is typed, what is wrong with it, and adding it. */
function useAddForm({
  projectId,
  kind,
  onAdded,
}: Pick<AddWebhookDialogProps, 'projectId' | 'kind' | 'onAdded'>) {
  const add = useAddWebhook(projectId);
  const [fields, setFields] = useState(newWebhook);
  const [errors, setErrors] = useState<WebhookErrors>({});
  const urlField = useRef<HTMLInputElement>(null);
  const refusal = refusalOf(add.error);
  // On opening, since the dialog puts focus on its title; and when the address was refused.
  useEffect(() => {
    urlField.current?.focus();
  }, [refusal]);
  const edit = (typed: Partial<WebhookFields>): void => {
    add.reset();
    setErrors({});
    setFields({ ...fields, ...typed });
  };
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (add.isPending) return;
    const found = errorsIn(kind, fields, window.location.origin);
    setErrors(found);
    if (Object.keys(found).length === 0) {
      add.mutate(requestOf(kind, fields), { onSuccess: onAdded });
    } else if (found.url !== undefined) urlField.current?.focus();
  };
  return {
    add,
    fields,
    errors: { ...errors, ...(refusal && { url: refusal }) },
    urlField,
    edit,
    submit,
  };
}

function Fields(props: {
  readonly kind: WebhookKind;
  readonly form: ReturnType<typeof useAddForm>;
}): ReactElement {
  const { kind, form } = props;
  const { add, fields, errors, urlField, edit } = form;
  const { url, placeholder, namePlaceholder } = texts[kind];
  return (
    <>
      <TextField
        ref={urlField}
        label={url}
        inputMode="url"
        placeholder={placeholder}
        value={fields.url}
        readOnly={add.isPending}
        error={errors.url}
        onChange={(typed) => {
          edit({ url: typed });
        }}
      />
      <TextField
        label="Name"
        maxLength={100}
        placeholder={namePlaceholder}
        // An address suggests a name; which channel a Slack one posts to only its owner knows.
        value={kind === 'slack' ? (fields.name ?? '') : nameOf(kind, fields)}
        readOnly={add.isPending}
        error={errors.name}
        onChange={(name) => {
          edit({ name });
        }}
      />
      <EventBoxes
        events={fields.events}
        disabled={add.isPending}
        error={errors.events}
        onChange={(events) => {
          edit({ events });
        }}
      />
    </>
  );
}

/** Asks where the messages go. A Slack channel gets one before it is stored, so a wrong URL never is. */
export function AddWebhookDialog(props: AddWebhookDialogProps): ReactElement {
  const { kind, another, onClose } = props;
  const form = useAddForm(props);
  const { add, submit } = form;
  const { title, add: addLabel, adding } = texts[kind];
  const close = (): void => {
    if (!add.isPending) onClose();
  };
  return (
    <Dialog title={title} onClose={close}>
      <form className="settings-form" noValidate onSubmit={submit}>
        {kind === 'slack' ? <SlackSteps another={another} /> : null}
        <Fields kind={kind} form={form} />
        <ActionError
          what="Could not add it"
          error={refusalOf(add.error) === undefined ? add.error : null}
        />
        <div className="settings-actions">
          <Button type="submit" variant="primary" busy={add.isPending}>
            {add.isPending ? adding : addLabel}
          </Button>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
