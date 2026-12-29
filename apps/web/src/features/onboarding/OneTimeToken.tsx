import type { ReactElement } from 'react';

import { OneTimeSecret } from '../../components/OneTimeSecret.tsx';

/** A project token that was just made, and where it goes. */
export function OneTimeToken({ token }: { readonly token: string }): ReactElement {
  return (
    <OneTimeSecret secret={token} name="project token">
      Store it as the secret <code>TARGUS_TOKEN</code> in your CI.
    </OneTimeSecret>
  );
}
