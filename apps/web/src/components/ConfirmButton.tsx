import { type ReactElement, useState } from 'react';
import { Button } from './Button.tsx';

export interface ConfirmButtonProps {
  readonly label: string;
  readonly confirmLabel: string;
  /** Tooltip on the first button, for a label too short to explain itself. */
  readonly tooltip?: string;
  /** `secondary` keeps both steps outlined, for a button that sits beside the primary action. */
  readonly variant?: 'primary' | 'secondary';
  readonly disabled?: boolean;
  readonly busy?: boolean;
  readonly onConfirm: () => void;
}

interface ConfirmStepProps {
  readonly variant: 'primary' | 'default';
  readonly label: string;
  readonly busy: boolean;
  readonly onAnswer: (confirmed: boolean) => void;
}

function ConfirmStep({ variant, label, busy, onAnswer }: ConfirmStepProps): ReactElement {
  return (
    <span
      className="confirm-group"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onAnswer(false);
      }}
    >
      <Button
        autoFocus
        variant={variant}
        busy={busy}
        onClick={() => {
          onAnswer(true);
        }}
      >
        {label}
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          onAnswer(false);
        }}
      >
        Cancel
      </Button>
    </span>
  );
}

/**
 * A button that asks for a second, explicit click before it acts (no `window.confirm`). Focus
 * follows the step on screen: to the confirmation, and back to the button after an answer.
 */
export function ConfirmButton({
  label,
  confirmLabel,
  tooltip,
  variant = 'primary',
  disabled = false,
  busy = false,
  onConfirm,
}: ConfirmButtonProps): ReactElement {
  const [step, setStep] = useState<'ready' | 'confirming' | 'answered'>('ready');
  const look = variant === 'primary' ? 'primary' : 'default';
  if (step === 'confirming' && !disabled) {
    return (
      <ConfirmStep
        variant={look}
        label={confirmLabel}
        busy={busy}
        onAnswer={(confirmed) => {
          setStep('answered');
          if (confirmed) onConfirm();
        }}
      />
    );
  }
  return (
    <Button
      variant={look}
      tooltip={tooltip}
      autoFocus={step === 'answered'}
      busy={busy}
      // Not `disabled`: what was just confirmed often leaves nothing to do, and focus is on it.
      aria-disabled={disabled || busy ? true : undefined}
      onClick={() => {
        if (!disabled) setStep('confirming');
      }}
    >
      {label}
    </Button>
  );
}
