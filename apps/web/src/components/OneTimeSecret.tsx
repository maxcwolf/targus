import { type ReactElement, type ReactNode, useState } from 'react';

import { Banner } from './Banner.tsx';
import { CopyButton } from './CopyButton.tsx';
import { LeaveGuard } from './LeaveGuard.tsx';
import './OneTimeSecret.css';

export interface OneTimeSecretProps {
  readonly secret: string;
  /** What it is, in the middle of a sentence: "project token". */
  readonly name: string;
  /** Where to store it. */
  readonly children: ReactNode;
}

/**
 * A secret that was just made. It can be read nowhere else, so this is the one time it can be seen,
 * and leaving the page before it is copied asks first.
 */
export function OneTimeSecret({ secret, name, children }: OneTimeSecretProps): ReactElement {
  const [copied, setCopied] = useState(false);
  const onCopied = (): void => {
    setCopied(true);
  };
  return (
    <>
      <Banner action={<CopyButton text={secret} label={`Copy the ${name}`} onCopied={onCopied} />}>
        Copy it now: it is shown only this once. {children}
      </Banner>
      <pre
        className="one-time-secret"
        aria-label={`${name.slice(0, 1).toUpperCase()}${name.slice(1)}`}
        onCopy={onCopied}
      >
        {secret}
      </pre>
      <LeaveGuard
        active={!copied}
        title={`Leave without the ${name}?`}
        leaveLabel="Leave without it"
      >
        You have not copied the {name} yet. It is shown only this once, so it is gone when you leave
        this page.
      </LeaveGuard>
    </>
  );
}
