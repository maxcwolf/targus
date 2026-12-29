import { type Quarantine, QuarantineRequest, type Snapshot } from '@targus/core/browser';
import { http, HttpResponse } from 'msw';

import { reviewer } from './fixtures.ts';
import { apiError, apiState, findBuild, server, withSummary } from './msw.ts';

/** A quarantine for the reason given, of octocat's unless somebody else asked for it. */
function quarantineFor(reason: string, login = reviewer.login): Quarantine {
  return { reason, by: { login, avatarUrl: reviewer.avatarUrl }, at: '2026-11-03T12:00:00Z' };
}

/** Puts a story of the stub API in quarantine before the page opens. */
export function setQuarantined(snapshotId: string, reason: string, login?: string): void {
  setQuarantine((snapshot) => snapshot.id === snapshotId, quarantineFor(reason, login));
}

function setQuarantine(
  isAffected: (snapshot: Snapshot) => boolean,
  quarantine: Snapshot['quarantine'],
): void {
  apiState.snapshots = apiState.snapshots.map((snapshot) =>
    isAffected(snapshot) ? { ...snapshot, quarantine } : snapshot,
  );
}

const snapshotOf = (id: unknown): Snapshot | undefined =>
  apiState.snapshots.find((snapshot) => snapshot.id === id);

/** The snapshot and those of its story's variants that are, or are not, quarantined with it. */
const withVariants = ({ id, buildId, storyId, quarantine }: Snapshot) => {
  return (other: Snapshot): boolean =>
    other.id === id ||
    (other.buildId === buildId &&
      other.storyId === storyId &&
      other.quarantine?.at === quarantine?.at);
};

/** Changes the quarantine of the snapshot's story in `variants`, and answers as the API. */
function change(
  snapshot: Snapshot,
  isAffected: (snapshot: Snapshot) => boolean,
  quarantine: Snapshot['quarantine'],
) {
  const variants = apiState.snapshots.filter(isAffected).map(({ variant }) => variant);
  setQuarantine(isAffected, quarantine);
  const build = findBuild(snapshot.buildId);
  if (!build) return apiError(404, 'not_found', 'No build');
  return HttpResponse.json({ ...withSummary(build), quarantine: quarantine ?? null, variants });
}

/** Lets the stub API quarantine stories and release them, until the end of the test. */
export function stubQuarantineApi(): void {
  server.use(
    http.put('*/api/snapshots/:id/quarantine', async ({ params, request }) => {
      const { reason, allVariants } = QuarantineRequest.parse(await request.json());
      const all = allVariants ? ' in all variants' : '';
      apiState.calls.push(`PUT /api/snapshots/${String(params.id)}/quarantine ${reason}${all}`);
      const snapshot = snapshotOf(params.id);
      if (!snapshot) return apiError(404, 'not_found', 'No snapshot');
      const { quarantine } = snapshot;
      if (quarantine !== undefined) {
        const isOwn = quarantine.by.login === reviewer.login;
        const kept = isOwn ? { ...quarantine, reason } : quarantine;
        return change(snapshot, withVariants(snapshot), kept);
      }
      const isAffected = allVariants
        ? withVariants(snapshot)
        : ({ id }: Snapshot): boolean => id === snapshot.id;
      return change(snapshot, isAffected, quarantineFor(reason));
    }),
    http.delete('*/api/snapshots/:id/quarantine', ({ params }) => {
      apiState.calls.push(`DELETE /api/snapshots/${String(params.id)}/quarantine`);
      const snapshot = snapshotOf(params.id);
      if (!snapshot) return apiError(404, 'not_found', 'No snapshot');
      return change(snapshot, withVariants(snapshot), undefined);
    }),
  );
}
