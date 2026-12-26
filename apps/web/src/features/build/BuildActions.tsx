import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ApproveAllResponse, Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { approveAll } from '../../api-client/index.ts';
import { buttonClass } from '../../components/button-class.ts';
import { Button } from '../../components/Button.tsx';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { plural } from '../../components/format.ts';
import { applyBuildUpdate } from './cache.ts';
import { forgetFailuresOf } from './decisions.ts';

export interface BuildActionsProps {
  readonly buildId: string;
  /** The changes still waiting for a decision, in build order. */
  readonly pending: readonly Snapshot[];
  /** True while the build is still uploading: nothing can be approved yet. */
  readonly uploading: boolean;
}

/**
 * The primary action: opens the first unreviewed change in the snapshot viewer. It walks through all
 * of them, so it leaves the search behind.
 */
function VerifyChanges({
  buildId,
  first,
}: {
  readonly buildId: string;
  readonly first: Snapshot | undefined;
}): ReactElement {
  if (!first) {
    return (
      <Button variant="primary" disabled>
        Verify changes
      </Button>
    );
  }
  return (
    <Link
      to="/builds/$buildId/snapshots/$snapshotId"
      params={{ buildId, snapshotId: first.id }}
      search={{ filter: 'unreviewed', q: undefined }}
      className={buttonClass({ variant: 'primary' })}
    >
      Verify changes
    </Link>
  );
}

/** After an approve-all: the changes another review decided first, which it left alone. */
function SkippedNote({ skipped }: { readonly skipped: number }): ReactElement | null {
  if (skipped === 0) return null;
  return (
    <span role="status" className="muted">
      {plural(skipped, 'change')} not approved: another review decided{' '}
      {skipped === 1 ? 'it' : 'them'} first
    </span>
  );
}

/**
 * The two ways to review a build: "Verify changes" walks the reviewer through the unreviewed
 * changes one by one, "Approve all" approves them at once after an inline confirmation.
 */
export function BuildActions({ buildId, pending, uploading }: BuildActionsProps): ReactElement {
  const queryClient = useQueryClient();
  // It takes the snapshots that wait for it as they are now, to know what it has answered.
  const mutation = useMutation<ApproveAllResponse, Error, readonly string[]>({
    mutationFn: () => approveAll(buildId),
    onSuccess: (response, snapshotIds) => {
      forgetFailuresOf(queryClient, buildId, snapshotIds);
      return applyBuildUpdate(queryClient, response);
    },
  });
  return (
    <div className="build-actions">
      <VerifyChanges buildId={buildId} first={pending[0]} />
      <ConfirmButton
        label={pending.length === 0 ? 'Approve all' : `Approve all (${String(pending.length)})`}
        tooltip="Approve every unreviewed change at once"
        confirmLabel={`Confirm: approve ${plural(pending.length, 'change')}`}
        variant="secondary"
        disabled={uploading || pending.length === 0}
        busy={mutation.isPending}
        onConfirm={() => {
          mutation.mutate(pending.map((snapshot) => snapshot.id));
        }}
      />
      {mutation.isError ? (
        <span role="alert" className="error-text">
          {mutation.error.message}
        </span>
      ) : null}
      <SkippedNote skipped={mutation.data?.skippedCount ?? 0} />
    </div>
  );
}
