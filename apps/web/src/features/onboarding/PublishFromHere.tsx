import type { ReactElement } from 'react';

import { CommandBlock } from '../../components/CommandBlock.tsx';

/** The two lines that point the CLI at this server, for the terminal of whoever publishes. */
export function PublishFromHere(): ReactElement {
  const { origin } = globalThis.location;
  return (
    <CommandBlock
      label="the address and the token"
      command={`export TARGUS_API_URL=${origin}\nread -rs TARGUS_TOKEN && export TARGUS_TOKEN`}
    />
  );
}
