import { type ReactElement, useState } from 'react';
import { Button } from './Button.tsx';

export interface ConfirmButtonProps {
  readonly label: string;
  readonly confirmLabel: string;
  /** Tooltip on the first button, for a label too short to explain itself. */
  readonly title?: string;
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
    <span className="confirm-group">
      <Button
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

/** A button that asks for a second, explicit click before it acts (no `window.confirm`). */
export function ConfirmButton({
  label,
  confirmLabel,
  title,
  variant = 'primary',
  disabled = false,
  busy = false,
  onConfirm,
}: ConfirmButtonProps): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const look = variant === 'primary' ? 'primary' : 'default';
  if (confirming && !disabled) {
    return (
      <ConfirmStep
        variant={look}
        label={confirmLabel}
        busy={busy}
        onAnswer={(confirmed) => {
          setConfirming(false);
          if (confirmed) onConfirm();
        }}
      />
    );
  }
  return (
    <Button
      variant={look}
      title={title}
      disabled={disabled}
      busy={busy}
      onClick={() => {
        setConfirming(true);
      }}
    >
      {label}
    </Button>
  );
}
