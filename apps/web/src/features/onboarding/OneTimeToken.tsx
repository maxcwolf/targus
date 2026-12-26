import { type ReactElement, useState } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { CopyButton } from '../../components/CopyButton.tsx';
import { LeaveGuard } from '../../components/LeaveGuard.tsx';
import './onboarding.css';

/**
 * A project token that was just made. It is stored readable nowhere, so this is the one time it can
 * be seen, and leaving the page before it is copied asks first.
 */
export function OneTimeToken({ token }: { readonly token: string }): ReactElement {
  const [copied, setCopied] = useState(false);
  const onCopied = (): void => {
    setCopied(true);
  };
  return (
    <>
      <Banner
        action={<CopyButton text={token} label="Copy the project token" onCopied={onCopied} />}
      >
        Copy it now: it is shown only this once. Store it as the secret <code>TARGUS_TOKEN</code> in
        your CI.
      </Banner>
      <pre className="token" aria-label="Project token" onCopy={onCopied}>
        {token}
      </pre>
      <LeaveGuard active={!copied} title="Leave without the token?" leaveLabel="Leave without it">
        You have not copied the project token yet. It is shown only this once, so it is gone when
        you leave this page.
      </LeaveGuard>
    </>
  );
}
