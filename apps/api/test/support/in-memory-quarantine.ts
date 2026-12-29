import type { StoryRef } from '../../src/ports/build-repository.ts';
import type {
  NewQuarantine,
  QuarantineRecord,
  QuarantineRef,
  QuarantineRepository,
} from '../../src/ports/quarantine-repository.ts';
import type { UserRepository } from '../../src/ports/user-repository.ts';
import { compareText, foreignKeyViolation } from './d1-semantics.ts';
import type { InMemoryBuilds } from './in-memory-builds.ts';

// The in-memory double of the quarantine repository. It and the adapters run one contract suite
// (test/support/contracts/quarantine.contract.ts).

/** A row of the table: one variant. */
type Row = Omit<NewQuarantine, 'variants'> & StoryRef;

/** The rows a quarantine names, as D1's foreign keys require, and those it is listed with. */
interface QuarantineParents {
  readonly builds: Pick<InMemoryBuilds, 'listStoryHistory'>;
  readonly users: Pick<UserRepository, 'findById'>;
}

function toRecordWith(users: QuarantineParents['users']) {
  return async (row: Row): Promise<QuarantineRecord> => {
    const { platform, storyId, variant, reason, createdAt } = row;
    const user = await users.findById(row.createdBy);
    const by = { login: user?.login ?? '', avatarUrl: user?.avatarUrl ?? '' };
    return { platform, storyId, variant, quarantine: { reason, by, at: createdAt.toISOString() } };
  };
}

/** Whether two rows are of one story of one project. */
const isSameStory = (a: Omit<Row, 'variant'>, b: Row): boolean =>
  a.projectId === b.projectId && a.platform === b.platform && a.storyId === b.storyId;

/** Whether a row is one of those written together as `quarantine`. */
const isPartOf = (projectId: string, { platform, storyId, createdAt }: QuarantineRef) => {
  return (row: Row): boolean =>
    row.projectId === projectId &&
    row.platform === platform &&
    row.storyId === storyId &&
    row.createdAt.getTime() === createdAt.getTime();
};

const lastFirst = (a: Row, b: Row): number =>
  b.createdAt.getTime() - a.createdAt.getTime() ||
  compareText(a.storyId, b.storyId) ||
  compareText(a.variant, b.variant);

export function createInMemoryQuarantine({
  builds,
  users,
}: QuarantineParents): QuarantineRepository {
  let all: Row[] = [];
  const toRecord = toRecordWith(users);
  return {
    listForPlatform: (projectId, platform) =>
      Promise.all(
        all.filter((row) => row.projectId === projectId && row.platform === platform).map(toRecord),
      ),
    async listForProject(projectId) {
      const rows = all.filter((row) => row.projectId === projectId).sort(lastFirst);
      const listed = rows.map(async (row) => {
        const [last] = await builds.listStoryHistory(projectId, row, { limit: 1 });
        if (last === undefined) return [];
        const { id: snapshotId, title, name, state } = last.snapshot;
        const { id, number, target, createdAt } = last.build;
        const latest = { snapshotId, state, build: { id, number, target, createdAt } };
        return [{ ...(await toRecord(row)), title, name, latest }];
      });
      return (await Promise.all(listed)).flat();
    },
    async add({ variants, ...quarantine }) {
      if ((await users.findById(quarantine.createdBy)) === null) {
        return foreignKeyViolation('quarantined_stories');
      }
      const taken = all.filter((row) => isSameStory(quarantine, row)).map((row) => row.variant);
      const added = variants.filter((variant) => !taken.includes(variant));
      all = [...all, ...added.map((variant) => ({ ...quarantine, variant }))];
    },
    setReason(projectId, quarantine, reason) {
      const isPart = isPartOf(projectId, quarantine);
      all = all.map((row) => (isPart(row) ? { ...row, reason } : row));
      return Promise.resolve();
    },
    remove(projectId, quarantine) {
      const isPart = isPartOf(projectId, quarantine);
      all = all.filter((row) => !isPart(row));
      return Promise.resolve();
    },
  };
}
