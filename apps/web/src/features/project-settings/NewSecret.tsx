import { type ReactElement, useEffect, useRef } from 'react';

import { Button } from '../../components/Button.tsx';
import { OneTimeSecret } from '../../components/OneTimeSecret.tsx';

export interface NewSecretProps {
  /** Of the webhook that was just added. */
  readonly name: string;
  readonly secret: string;
  readonly testing: boolean;
  readonly onTest: () => void;
  readonly onDone: () => void;
}

/** The secret of a webhook that was just added, until the reviewer says they have it. */
export function NewSecret(props: NewSecretProps): ReactElement {
  const { name, secret, testing, onTest, onDone } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  // The dialog that had focus has made way for this.
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <div className="new-token">
      <h4 ref={heading} tabIndex={-1}>
        Webhook “{name}” added
      </h4>
      <OneTimeSecret secret={secret} name="signing secret">
        Your server checks with it that a message really comes from targus.
      </OneTimeSecret>
      <div className="settings-actions">
        <Button busy={testing} onClick={onTest}>
          Send test
        </Button>
        <Button onClick={onDone}>I have stored it</Button>
      </div>
    </div>
  );
}
