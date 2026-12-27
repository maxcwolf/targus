import type { NewBuild } from '@targus/core';
import { describe, expect, it } from 'vitest';

import type { ApiBuildRepository, SnapshotRecord } from '../../../src/ports/build-repository.ts';
import type {
  NewQuarantine,
  QuarantineRepository,
} from '../../../src/ports/quarantine-repository.ts';
import type { UserRepository } from '../../../src/ports/user-repository.ts';
import { isForeignKeyViolation } from '../d1-semantics.ts';
import { newBuild, snapshotRecord } from '../fixtures.ts';
import { completionOf } from './build-harness.ts';

/** A quarantine repository, and the repositories of what a quarantine names. */
export interface QuarantineHarness {
  readonly repository: QuarantineRepository;
  readonly builds: ApiBuildRepository;
  readonly users: UserRepository;
  readonly seedProject: (key: string) => Promise<string>;
}

const day = (date: number): Date => new Date(Date.UTC(2026, 0, date));
const onIpad = { target: 'ipad' };
let githubId = 9600;

async function seedUser({ users }: QuarantineHarness, login: string): Promise<string> {
  githubId += 1;
  const avatarUrl = `https://avatars.test/${login}`;
  const id = `user-${login}`;
  return (await users.upsertByGithubId({ id, githubId, login, avatarUrl, now: day(1) })).id;
}

/** `clock` of `projectId`, quarantined on iOS. */
function quarantined(projectId: string, overrides: Partial<NewQuarantine> = {}): NewQuarantine {
  return {
    projectId,
    platform: 'ios',
    storyId: 'clock',
    variants: ['default'],
    reason: 'shows the time',
    createdBy: 'user-missing',
    createdAt: day(2),
    ...overrides,
  };
}

/** A completed build with one snapshot, whose id is the build's with `-s`. */
async function seedBuild(
  { builds }: QuarantineHarness,
  projectId: string,
  id: string,
  snapshot: Partial<SnapshotRecord>,
  overrides: Partial<NewBuild> = {},
): Promise<void> {
  await builds.create(newBuild(id, projectId, overrides));
  const records = [snapshotRecord(`${id}-s`, id, { storyId: 'clock', ...snapshot })];
  await builds.completeWithResults(id, records, completionOf(records));
}

type Harness = () => QuarantineHarness;

function describeStories(name: string, harness: Harness): void {
  describe(`${name} listForPlatform`, () => {
    it("lists a project's quarantined stories of one platform, with who, when and why", async () => {
      const h = harness();
      const projectId = await h.seedProject('qc-a');
      const otherId = await h.seedProject('qc-b');
      const createdBy = await seedUser(h, 'qc-ann');
      const story = quarantined(projectId, { createdBy });
      await h.repository.add(story);
      await h.repository.add({ ...story, variants: ['dark'] });
      await h.repository.add({ ...story, storyId: 'web-only', platform: 'web' });
      await h.repository.add({ ...story, storyId: 'other', projectId: otherId });

      const listed = await h.repository.listForPlatform(projectId, 'ios');

      expect(listed.map(({ storyId, variant }) => `${storyId} ${variant}`).sort()).toEqual([
        'clock dark',
        'clock default',
      ]);
      expect(listed[0]).toMatchObject({
        platform: 'ios',
        quarantine: {
          reason: 'shows the time',
          by: { login: 'qc-ann', avatarUrl: 'https://avatars.test/qc-ann' },
          at: day(2).toISOString(),
        },
      });
      expect(await h.repository.listForPlatform(projectId, 'android')).toEqual([]);
    });
  });
}

function describeAdd(name: string, harness: Harness): void {
  describe(`${name} add`, () => {
    it('keeps the first of two quarantines of a variant', async () => {
      const h = harness();
      const projectId = await h.seedProject('qc-c');
      const [ann, bob] = [await seedUser(h, 'qc-cat'), await seedUser(h, 'qc-dan')];
      const story = quarantined(projectId, { createdBy: ann });
      await h.repository.add(story);
      const later = { ...story, createdBy: bob, reason: 'later', createdAt: day(3) };
      await h.repository.add({ ...later, variants: ['default', 'dark'] });

      const listed = await h.repository.listForPlatform(projectId, 'ios');

      const said = listed.map(({ variant, quarantine }) => [
        variant,
        quarantine.reason,
        quarantine.by.login,
      ]);
      expect(said.sort()).toEqual([
        ['dark', 'later', 'qc-dan'],
        ['default', 'shows the time', 'qc-cat'],
      ]);
    });

    it('takes more variants than D1 binds parameters', async () => {
      const h = harness();
      const projectId = await h.seedProject('qc-h');
      const variants = Array.from({ length: 40 }, (_, index) => `mode-${String(index)}`);
      const createdBy = await seedUser(h, 'qc-fay');
      await h.repository.add(quarantined(projectId, { createdBy, variants }));

      expect(await h.repository.listForPlatform(projectId, 'ios')).toHaveLength(40);
    });

    it('refuses a quarantine of nobody', async () => {
      const h = harness();
      const projectId = await h.seedProject('qc-e');

      const failed = await h.repository
        .add(quarantined(projectId))
        .then(() => false, isForeignKeyViolation);

      expect(failed).toBe(true);
    });
  });
}

function describeOne(name: string, harness: Harness): void {
  describe(`${name} setReason and remove`, () => {
    it('changes and ends one quarantine, in all of its variants and in no other', async () => {
      const h = harness();
      const projectId = await h.seedProject('qc-i');
      const otherId = await h.seedProject('qc-d');
      const createdBy = await seedUser(h, 'qc-gil');
      const story = quarantined(projectId, { createdBy, variants: ['default', 'dark'] });
      await h.repository.add(story);
      await h.repository.add({ ...story, variants: ['ax5'], createdAt: day(3) });
      await h.repository.add({ ...story, storyId: 'other' });
      await h.repository.add({ ...story, platform: 'web' });
      await h.repository.add({ ...story, projectId: otherId });
      const left = async () => {
        const all = [
          ...(await h.repository.listForPlatform(projectId, 'ios')),
          ...(await h.repository.listForPlatform(projectId, 'web')),
          ...(await h.repository.listForPlatform(otherId, 'ios')),
        ];
        return all.map((q) => `${q.platform} ${q.storyId} ${q.variant} ${q.quarantine.reason}`);
      };
      const others = [
        'ios clock ax5 shows the time',
        'ios other dark shows the time',
        'ios other default shows the time',
        'web clock dark shows the time',
        'web clock default shows the time',
        'ios clock dark shows the time',
        'ios clock default shows the time',
      ].sort();

      await h.repository.setReason(projectId, story, 'see issue 4');
      expect((await left()).sort()).toEqual(
        [...others, 'ios clock dark see issue 4', 'ios clock default see issue 4'].sort(),
      );

      await h.repository.remove(projectId, story);
      await h.repository.remove(projectId, story);
      expect((await left()).sort()).toEqual(others);
    });
  });
}

function describeList(name: string, harness: Harness): void {
  describe(`${name} listForProject`, () => {
    it('lists the stories, last first, with the newest build each gave trouble in', async () => {
      const h = harness();
      const projectId = await h.seedProject('qc-f');
      const otherId = await h.seedProject('qc-g');
      const createdBy = await seedUser(h, 'qc-eve');
      const names = { title: 'Kit/Clock', name: 'Ticking' };
      await seedBuild(h, projectId, 'qc-f1', { state: 'new', ...names });
      await seedBuild(h, projectId, 'qc-f2', { state: 'unstable', ...names }, onIpad);
      await seedBuild(h, projectId, 'qc-f3', { state: 'unchanged', ...names });
      await seedBuild(h, projectId, 'qc-f4', { state: 'skipped', ...names });
      await seedBuild(h, projectId, 'qc-f5', { state: 'error', variant: 'dark' });
      await seedBuild(h, projectId, 'qc-f6', { state: 'changed' }, { platform: 'web' });
      await seedBuild(h, otherId, 'qc-g1', { state: 'changed' });
      const story = quarantined(projectId, { createdBy });
      await h.repository.add(story);
      await h.repository.add({ ...story, variants: ['dark'], createdAt: day(5) });
      await h.repository.add({ ...story, platform: 'web', createdAt: day(4) });
      await h.repository.add({ ...story, projectId: otherId });

      const stories = await h.repository.listForProject(projectId);

      expect(stories.map(({ platform, variant }) => `${platform} ${variant}`)).toEqual([
        'ios dark',
        'web default',
        'ios default',
      ]);
      expect(stories.map(({ latest }) => latest.snapshotId)).toEqual([
        'qc-f5-s',
        'qc-f6-s',
        'qc-f2-s',
      ]);
      expect(stories[2]).toEqual({
        platform: 'ios',
        storyId: 'clock',
        variant: 'default',
        ...names,
        quarantine: {
          reason: 'shows the time',
          by: { login: 'qc-eve', avatarUrl: 'https://avatars.test/qc-eve' },
          at: day(2).toISOString(),
        },
        latest: {
          snapshotId: 'qc-f2-s',
          state: 'unstable',
          build: { id: 'qc-f2', number: 2, createdAt: day(1).toISOString(), ...onIpad },
        },
      });
    });
  });
}

/** `QuarantineRepository`, run against every storage adapter and the in-memory double. */
export function describeQuarantineContract(name: string, harness: Harness): void {
  describeStories(name, harness);
  describeAdd(name, harness);
  describeOne(name, harness);
  describeList(name, harness);
}
