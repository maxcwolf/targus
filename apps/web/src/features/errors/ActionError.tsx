import type { ReactElement, ReactNode } from 'react';

import { ApiRequestError, isSignedOut } from '../../api-client/index.ts';
import { Banner } from '../../components/Banner.tsx';

export interface ActionErrorProps {
  /** What was tried, as the start of a sentence: "Could not create the token". */
  readonly what: string;
  /** Why, or null when nothing went wrong. */
  readonly error: Error | null;
  /** What to do about it, when that is not simply doing it again. */
  readonly action?: ReactNode;
}

/** The server's own fault, whose message means nothing to the reviewer. */
function isServerFault(error: Error): error is ApiRequestError {
  return error instanceof ApiRequestError && error.status >= 500;
}

function Reason({ error }: { readonly error: Error }): ReactElement {
  if (!isServerFault(error)) return <>{error.message}</>;
  return (
    <>
      something went wrong on the server. Try again in a minute.
      {error.requestId === null ? null : (
        <span className="request-id">
          {' '}
          If it keeps failing, report this request id: <code>{error.requestId}</code>
        </span>
      )}
    </>
  );
}

/** Why something the reviewer did had no effect, next to where they did it. */
export function ActionError({ what, error, action }: ActionErrorProps): ReactElement | null {
  if (error === null) return null;
  return (
    <Banner tone="error" role="alert" action={action}>
      {/* A 401 says all of it itself (api-client/http.ts). */}
      {isSignedOut(error) ? null : `${what}: `}
      <Reason error={error} />
    </Banner>
  );
}
