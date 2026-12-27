import { describe, expect, it } from 'vitest';

import type { ApprovalRepository } from '../../../src/ports/approval-repository.ts';
import type { ApiBuildRepository } from '../../../src/ports/build-repository.ts';
import { newBuild, snapshotRecord } from '../fixtures.ts';
import { completionOf } from './build-harness.ts';
import type { ImageHarness } from './image.contract.ts';

/** An images repository with the builds and approvals that name images. */
export interface ImageRetentionHarness extends Pick<ImageHarness, 'images' | 'stored'> {
  readonly builds: ApiBuildRepository;
  readonly approvals: ApprovalRepository;
  readonly seedProject: (key: string) => Promise<string>;
}

type Harness = () => ImageRetentionHarness;

// Older than what any other suite records: `forgetUnused` looks at every image.
const day = 24 * 3_600_000;
const onDay = (days: number) => new Date(Date.UTC(1998, 0, 1) + days * day);
const at = new Date(Date.UTC(2026, 0, 1));

const tagged = (tag: string): string => tag.padEnd(64, '0');

/** Records an image as last used, and uploaded by the project, on the day. */
async function store(
  { images }: ImageRetentionHarness,
  projectId: string,
  hash: string,
  days: number,
): Promise<void> {
  await images.record({ hash, sizeBytes: 1, width: 1, height: 1 }, onDay(days));
  await images.recordUpload(projectId, hash, onDay(days));
}

async function dropsUnused(harness: ImageRetentionHarness): Promise<void> {
  const { images, stored } = harness;
  const projectId = await harness.seedProject('ir-drop');
  const [first, second, third, recent] = ['ir-d1', 'ir-d2', 'ir-d3', 'ir-d4'].map(tagged) as [
    string,
    string,
    string,
    string,
  ];
  await store(harness, projectId, third, 3);
  await store(harness, projectId, first, 1);
  await store(harness, projectId, second, 2);
  await store(harness, projectId, recent, 10);
  await images.setThumbnail(projectId, first, tagged('ir-small'));

  expect([...(await images.forgetUnused(onDay(10), at, 2))].sort()).toEqual([first, second]);
  expect(await images.missing([first, third])).toEqual([first]);
  expect(await images.forgetUnused(onDay(10), at, 2)).toEqual([third]);
  expect(await images.forgetUnused(onDay(10), at, 2)).toEqual([]);

  expect(await stored(first)).toBeNull();
  expect(await images.notUploadedBy(projectId, [first, recent])).toEqual([first]);
  // Its thumbnail is nobody's any more, so the file goes too (`FileRepository.forgetUnused`).
  await store(harness, projectId, first, 20);
  expect(await images.findUpload(projectId, first)).toMatchObject({ thumbnailHash: null });
}

async function keepsWhatIsNamed(harness: ImageRetentionHarness): Promise<void> {
  const { images, builds, approvals, stored } = harness;
  const projectId = await harness.seedProject('ir-keep');
  const [capture, baseline, diff, approved, unused] = [
    'ir-k1',
    'ir-k2',
    'ir-k3',
    'ir-k4',
    'ir-k5',
  ].map(tagged) as [string, string, string, string, string];
  for (const hash of [capture, baseline, diff, approved, unused]) {
    await store(harness, projectId, hash, 1);
  }
  await builds.create(newBuild('ir-build', projectId));
  const hashes = { imageHash: capture, baselineHash: baseline, diffHash: diff };
  const shown = snapshotRecord('ir-snapshot', 'ir-build', hashes);
  await builds.completeWithResults('ir-build', [shown], completionOf([shown]));
  await approvals.create('ir-approval', {
    projectId,
    storyId: 'ir--story',
    variant: '',
    fromHash: null,
    toHash: approved,
    approvedBy: 'octocat',
    approvedAt: at.toISOString(),
  });

  expect(await images.forgetUnused(onDay(10), at, 10)).toEqual([unused]);

  for (const hash of [capture, baseline, diff, approved]) {
    expect(await stored(hash)).toMatchObject({ hash, lastReferencedAt: at });
  }
  expect(await images.notUploadedBy(projectId, [capture, unused])).toEqual([unused]);
}

/** `forgetUnused` of `ImageRepository`, for every database and the in-memory double. */
export function describeImageRetention(name: string, harness: Harness): void {
  describe(`${name} forgetUnused`, () => {
    it('drops the images unused for longest, with their uploads', () => dropsUnused(harness()));
    it('keeps, and marks as used, every image a snapshot or an approval names', () =>
      keepsWhatIsNamed(harness()));
  });
}
