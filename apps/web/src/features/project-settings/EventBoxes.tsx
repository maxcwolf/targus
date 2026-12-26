import { webhookEventLabels, type WebhookEventName, webhookEventNames } from '@targus/core/browser';
import { type ReactElement, useId } from 'react';

import { useFeature } from '../auth/index.ts';

const explained: Readonly<Record<WebhookEventName, string>> = {
  'build.needs_review': 'A build found changes that nobody has decided on.',
  'build.failed': 'Stories failed to render, or a run did not finish.',
  'build.reviewed': 'The last change of a build was approved, or the first one was denied.',
  'comment.added': 'Somebody commented on a story.',
};

export interface EventBoxesProps {
  readonly events: readonly WebhookEventName[];
  readonly disabled: boolean;
  readonly error?: string | undefined;
  readonly onChange: (events: WebhookEventName[]) => void;
}

/** What a webhook is told of, a box for each event. */
export function EventBoxes(props: EventBoxesProps): ReactElement {
  const { events, disabled, error, onChange } = props;
  const id = useId();
  const hasComments = useFeature('comments');
  const offered = webhookEventNames.filter((name) => hasComments || name !== 'comment.added');
  return (
    <fieldset className="event-boxes" aria-describedby={error ? `${id}-error` : undefined}>
      <legend>Send a message for</legend>
      {offered.map((name) => (
        <label key={name} className="event-box">
          <input
            type="checkbox"
            disabled={disabled}
            checked={events.includes(name)}
            aria-describedby={`${id}-${name}`}
            onChange={(event) => {
              const { checked } = event.target;
              const isOn = (known: WebhookEventName) =>
                known === name ? checked : events.includes(known);
              onChange(webhookEventNames.filter(isOn));
            }}
          />
          <span>
            {webhookEventLabels[name]}
            <span id={`${id}-${name}`} className="event-about">
              {explained[name]}
            </span>
          </span>
        </label>
      ))}
      {error ? (
        <p id={`${id}-error`} role="alert" className="error-text">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
