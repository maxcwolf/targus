import { maxCommentLength } from '@targus/core/browser';
import type { ReactElement, ReactNode, Ref } from 'react';

import { Button } from '../../components/Button.tsx';
import { useDraft, writeDraft } from '../../components/drafts.ts';
import { TextArea } from '../../components/TextArea.tsx';
import { ActionError } from '../errors/index.ts';

export interface ComposerProps {
  /** What the box is for: "New comment". */
  readonly label: string;
  /** Where the text is kept until it is sent. */
  readonly draftKey: string;
  readonly submitLabel: string;
  readonly placeholder?: string;
  /** Why what was sent from this box last was not stored; its text is back in the box. */
  readonly error: Error | null;
  /** Sends the text, which is not empty and not too long. */
  readonly onSubmit: (text: string) => void;
  /** Another button beside it. It gets the text, or null while that cannot be sent. */
  readonly secondary?: (text: string | null) => ReactNode;
  /** The reviewer has opened it since the comments are shown; it was not simply there. */
  readonly justOpened?: boolean;
  readonly ref?: Ref<HTMLTextAreaElement>;
}

function lengthProblem(text: string): string | undefined {
  const over = text.trim().length - maxCommentLength;
  if (over <= 0) return undefined;
  return `Too long by ${String(over)} ${over === 1 ? 'character' : 'characters'}. The most is ${String(maxCommentLength)}.`;
}

/** A box to write a comment in, and the button that sends it. Ctrl or Cmd with Enter sends it too. */
export function Composer(props: ComposerProps): ReactElement {
  const { label, draftKey, submitLabel, error, onSubmit, secondary, justOpened, ...box } = props;
  const draft = useDraft(draftKey) ?? '';
  const problem = lengthProblem(draft);
  const text = draft.trim() === '' || problem !== undefined ? null : draft.trim();
  const submit = (): void => {
    if (text !== null) onSubmit(text);
  };
  return (
    <form
      className={justOpened ? 'composer just-opened' : 'composer'}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <ActionError what="Not saved" error={draft === '' ? null : error} />
      <TextArea
        {...box}
        label={label}
        value={draft}
        onChange={(value) => {
          writeDraft(draftKey, value);
        }}
        error={problem}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit();
          }
          // The keyboard goes back to the page's shortcuts; the text stays.
          if (event.key === 'Escape') event.currentTarget.blur();
        }}
      />
      <div className="composer-actions">
        <Button
          type="submit"
          size="small"
          variant="primary"
          tooltip={`${submitLabel} (Ctrl or ⌘ + Enter)`}
          // Not `disabled`, which would drop focus as soon as the comment is sent.
          aria-disabled={text === null ? true : undefined}
        >
          {submitLabel}
        </Button>
        {secondary?.(text)}
      </div>
    </form>
  );
}
