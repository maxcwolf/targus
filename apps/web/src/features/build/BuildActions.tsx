import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { approveAll } from '../../api-client/index.ts';
import { buttonClass } from '../../components/button-class.ts';
import { Button } from '../../components/Button.tsx';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { plural } from '../../components/format.ts';
import { applyBuildUpdate } from './cache.ts';

export interface BuildActionsProps {
  readonly buildId: string;
  /** The changes still waiting for a decision, in build order. */
  readonly pending: readonly Snapshot[];
  /** True while the build is still uploading: nothing can be approved yet. */
  readonly uploading: boolean;
}

/** The primary action: opens the first unreviewed change in the snapshot viewer. */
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
      search={{ filter: 'unreviewed' }}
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
 * Chromatic's pair of build actions: "Verify changes" walks the reviewer through the unreviewed
 * changes one by one, "Batch" approves all of them at once after an inline confirmation.
 */
export function BuildActions({ buildId, pending, uploading }: BuildActionsProps): ReactElement {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => approveAll(buildId),
    onSuccess: (response) => applyBuildUpdate(queryClient, response),
  });
  return (
    <div className="build-actions">
      <VerifyChanges buildId={buildId} first={pending[0]} />
      <ConfirmButton
        label="Batch"
        title="Approve every unreviewed change at once"
        confirmLabel={`Confirm: approve ${plural(pending.length, 'change')}`}
        variant="secondary"
        disabled={uploading || pending.length === 0}
        busy={mutation.isPending}
        onConfirm={() => {
          mutation.mutate();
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
