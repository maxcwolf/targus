import type { StorybookChannel } from '@targus/core';

import type { ChannelPort } from './capture-deps.ts';

/** Test-only: a port whose simulators all talk over `channel`. */
export function portOf(channel: StorybookChannel): ChannelPort {
  return { port: 7007, channelOf: () => channel, close: () => Promise.resolve() };
}
