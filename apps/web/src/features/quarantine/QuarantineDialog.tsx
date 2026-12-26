import { maxQuarantineReasonLength } from '@targus/core/browser';
import {
  type ReactElement,
  type ReactNode,
  type SubmitEvent,
  useEffect,
  useRef,
  useState,
} from 'react';

import { Button } from '../../components/Button.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { TextField } from '../../components/TextField.tsx';
import { ActionError } from '../errors/index.ts';
import type { AskedQuarantine } from './useQuarantine.ts';
import { variantNames } from './variants.ts';

interface FormProps {
  readonly title: string;
  readonly submitLabel: string;
  readonly busyLabel: string;
  readonly failed: string;
  readonly busy: boolean;
  readonly error: Error | null;
  /** What stands in the field when the dialog opens. */
  readonly initialReason?: string;
  readonly onClose: () => void;
  readonly onSubmit: (reason: string) => void;
  readonly children?: ReactNode;
  /** Between the reason and the buttons. */
  readonly more?: ReactNode;
}

/** A dialog that asks why a story is quarantined, and does not take nothing for an answer. */
function ReasonDialog(props: FormProps): ReactElement {
  const { busy, onClose, onSubmit } = props;
  const [reason, setReason] = useState(props.initialReason ?? '');
  const [checked, setChecked] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const trimmed = reason.trim();
  useEffect(() => {
    field.current?.focus();
  }, []);
  const close = (): void => {
    if (!busy) onClose();
  };
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (busy) return;
    setChecked(true);
    if (trimmed === '') field.current?.focus();
    else onSubmit(trimmed);
  };
  const missing = checked && trimmed === '';
  return (
    <Dialog title={props.title} onClose={close}>
      <form className="quarantine-form" noValidate onSubmit={submit}>
        {props.children}
        <TextField
          ref={field}
          label="Reason"
          hint="Everybody who meets the story sees it. A link to the issue helps."
          value={reason}
          maxLength={maxQuarantineReasonLength}
          readOnly={busy}
          error={missing ? 'Say why, so others know what it waits for.' : undefined}
          onChange={setReason}
        />
        {props.more}
        <ActionError what={props.failed} error={props.error} />
        <div className="quarantine-buttons">
          <Button type="submit" variant="primary" busy={busy}>
            {busy ? props.busyLabel : props.submitLabel}
          </Button>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export interface QuarantineDialogProps {
  /** The story with its variant. */
  readonly story: string;
  /** Its other variants, which decide checks until they are quarantined too. */
  readonly others: readonly string[];
  readonly busy: boolean;
  readonly error: Error | null;
  readonly onClose: () => void;
  readonly onQuarantine: (asked: AskedQuarantine) => void;
}

/** Says what a quarantine does, asks why the story needs one, and whether all its variants do. */
export function QuarantineDialog(props: QuarantineDialogProps): ReactElement {
  const { story, others, busy, error, onClose, onQuarantine } = props;
  const [all, setAll] = useState(others.length > 0);
  return (
    <ReasonDialog
      title="Quarantine this story?"
      submitLabel="Quarantine story"
      busyLabel="Quarantining…"
      failed="Could not quarantine the story"
      {...{ busy, error, onClose }}
      onSubmit={(reason) => {
        onQuarantine({ reason, allVariants: all });
      }}
      more={
        others.length === 0 ? null : (
          <label className="quarantine-variants">
            <input
              type="checkbox"
              checked={all}
              disabled={busy}
              onChange={(event) => {
                setAll(event.target.checked);
              }}
            />
            <span>
              {others.length === 1 ? 'Its other variant too' : 'Its other variants too'}:{' '}
              {variantNames(others)}
            </span>
          </label>
        )
      }
    >
      <p>
        <strong>{story}</strong> will still be captured and shown, but its changes and errors will
        not hold back the check of any build of this platform, until somebody releases it.
      </p>
    </ReasonDialog>
  );
}

/** Lets whoever quarantined the story say more about why, such as where the issue is. */
export function ChangeReasonDialog(props: {
  readonly reason: string;
  readonly busy: boolean;
  readonly error: Error | null;
  readonly onClose: () => void;
  readonly onChange: (asked: AskedQuarantine) => void;
}): ReactElement {
  const { reason, busy, error, onClose, onChange } = props;
  return (
    <ReasonDialog
      title="Why is this story quarantined?"
      submitLabel="Save reason"
      busyLabel="Saving…"
      failed="Could not change the reason"
      initialReason={reason}
      {...{ busy, error, onClose }}
      onSubmit={(changed) => {
        onChange({ reason: changed, allVariants: false });
      }}
    />
  );
}
