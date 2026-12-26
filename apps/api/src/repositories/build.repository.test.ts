import { env } from 'cloudflare:workers';

import {
  d1BuildHarness,
  inMemoryBuildHarness,
} from '../../test/support/contracts/build-harness.ts';
import { describeBuildAbandonContract } from '../../test/support/contracts/build-abandon.contract.ts';
import { describeBuildBaselineContract } from '../../test/support/contracts/build-baseline.contract.ts';
import { describeBuildHistory } from '../../test/support/contracts/build-history.contract.ts';
import { describeBuildLists } from '../../test/support/contracts/build-lists.contract.ts';
import { describeBuildPruneContract } from '../../test/support/contracts/build-prune.contract.ts';
import { describeBuildContract } from '../../test/support/contracts/build.contract.ts';

describeBuildContract('D1BuildRepository (local D1)', () => d1BuildHarness(env.DB));
describeBuildContract('in-memory builds double', inMemoryBuildHarness);
describeBuildHistory('D1BuildRepository (local D1)', () => d1BuildHarness(env.DB));
describeBuildHistory('in-memory builds double', inMemoryBuildHarness);
describeBuildBaselineContract('D1BuildRepository (local D1)', () => d1BuildHarness(env.DB));
describeBuildBaselineContract('in-memory builds double', inMemoryBuildHarness);
describeBuildAbandonContract('D1BuildRepository (local D1)', () => d1BuildHarness(env.DB));
describeBuildAbandonContract('in-memory builds double', inMemoryBuildHarness);
describeBuildPruneContract('D1BuildRepository (local D1)', () => d1BuildHarness(env.DB));
describeBuildPruneContract('in-memory builds double', inMemoryBuildHarness);
describeBuildLists('D1BuildRepository (local D1)', () => d1BuildHarness(env.DB));
describeBuildLists('in-memory builds double', inMemoryBuildHarness);
