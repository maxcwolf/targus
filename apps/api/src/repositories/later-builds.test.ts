import { env } from 'cloudflare:workers';

import {
  d1BuildHarness,
  inMemoryBuildHarness,
} from '../../test/support/contracts/build-harness.ts';
import { describeLaterBuilds } from '../../test/support/contracts/build-later.contract.ts';

describeLaterBuilds('D1BuildRepository (local D1)', () => d1BuildHarness(env.DB));
describeLaterBuilds('in-memory builds double', inMemoryBuildHarness);
