import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { ApiRequestError, isSignedOut } from '../../api-client/index.ts';
import { CrashPanel } from '../../components/CrashPanel.tsx';
import { PageTitle } from '../../components/PageTitle.tsx';
import { SignIn, useSessionExpired } from '../auth/index.ts';

interface RequestIdProps {
  /** The id the API gave the failed request (ADR 0020), or null when it never answered. */
  readonly requestId?: string | null | undefined;
}

/**
 * The failed request's id as plain, selectable text after its label, so a reviewer reporting
 * the error can quote the one value that finds its log line. Nothing when there is no id.
 */
function RequestId({ requestId }: RequestIdProps): ReactElement | null {
  if (requestId == null) return null;
  return (
    <p className="request-id">
      Request id: <code>{requestId}</code>
    </p>
  );
}

function requestIdOf(error: Error): string | null {
  return error instanceof ApiRequestError ? error.requestId : null;
}

/** A page-level "this does not exist" message. */
export function NotFound({
  message,
  requestId,
}: { readonly message?: string } & RequestIdProps): ReactElement {
  return (
    <section className="panel" role="alert">
      <PageTitle parts={['Not found']} />
      <h1>Not found</h1>
      <p>{message ?? 'There is nothing at this address.'}</p>
      <RequestId requestId={requestId} />
      <Link to="/">Back to projects</Link>
    </section>
  );
}

/** A 403 that says nothing but its own name; the API says why whenever it knows. */
const isGeneric = (message: string): boolean => /^forbidden$/i.test(message);

function Forbidden({
  message,
  requestId,
}: { readonly message: string } & RequestIdProps): ReactElement {
  return (
    <section className="panel" role="alert">
      <PageTitle parts={['No access']} />
      <h1>No access</h1>
      <p>{isGeneric(message) ? "You're not a member of this project's org." : message}</p>
      <RequestId requestId={requestId} />
      <Link to="/">Back to projects</Link>
    </section>
  );
}

/**
 * A page whose query answered 401. While the auth gate shows its "signed out" notice (with the
 * sign-in link) above, this only says why the page is empty; otherwise it is the sign-in panel.
 */
function SignedOut(): ReactElement {
  const expired = useSessionExpired();
  if (!expired) return <SignIn />;
  return (
    <section className="panel" role="alert">
      <h1>Signed out</h1>
      <p>Sign in again to load this page.</p>
    </section>
  );
}

/**
 * Turns a failed query into the right page: sign in, no access, not found, or a generic error.
 * Each but the sign-in page shows the request id when the API answered with one.
 */
export function ErrorView({ error }: { readonly error: Error }): ReactElement {
  if (isSignedOut(error)) return <SignedOut />;
  const requestId = requestIdOf(error);
  if (error instanceof ApiRequestError) {
    if (error.status === 403) return <Forbidden message={error.message} requestId={requestId} />;
    if (error.status === 404) return <NotFound message={error.message} requestId={requestId} />;
  }
  return (
    <section className="panel" role="alert">
      <PageTitle parts={['Something went wrong']} />
      <h1>Something went wrong</h1>
      <p>{error.message}</p>
      <RequestId requestId={requestId} />
    </section>
  );
}

/**
 * The router's error element for every route (`defaultErrorComponent`): a render crash in a
 * page shows this inside the layout instead of the router's bare default.
 */
export function RouteCrash(): ReactElement {
  return (
    <CrashPanel
      onReload={() => {
        globalThis.location.reload();
      }}
    />
  );
}
