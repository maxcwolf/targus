import { describe, expect, it } from 'vitest';

import { IosConfig } from './ios-config.ts';

/** The first problem of a config, or its devices. */
function parse(settings: object) {
  const parsed = IosConfig.safeParse(settings);
  return parsed.success ? parsed.data.devices : parsed.error.issues[0]?.message;
}

const pad = { name: 'iPad mini (A17 Pro)', target: 'ipad' };

describe('platforms.ios.devices', () => {
  it('takes names, and names with a target', () => {
    expect(parse({ devices: ['iPhone 16', pad], runtime: 'iOS 26.0' })).toEqual([
      { name: 'iPhone 16' },
      pad,
    ]);
  });

  it.each([
    [[], 'name at least one device'],
    [[{ name: 'A', target: 'iPad!' }], 'expected up to 32 lowercase letters, digits and dashes'],
    [[7], "expected a simulator type such as 'iPhone 16', or { name, target }"],
    [['A', 'B'], `"A" and "B" have no target: give one of them a target, e.g. target: 'ipad'`],
    [
      ['A', 'B', pad, 'C'],
      `"A", "B" and "C" have no target: give all but one of them a target, e.g. target: 'ipad'`,
    ],
    [['iPhone 16', { name: 'iphone 16', target: 'b' }], '"iphone 16" is listed twice'],
    [[pad, { ...pad, name: 'B' }], '"iPad mini (A17 Pro)" and "B" have the same target, ipad'],
  ])('refuses %j', (devices, message) => {
    expect(parse({ devices })).toContain(message);
  });

  it('counts the target a dark device has without one of its own', () => {
    const devices = ['iPhone 16', { name: 'iPhone 17', target: 'dark' }];

    expect(parse({ devices })).toHaveLength(2);
    expect(parse({ devices, appearance: 'dark' })).toBe(
      '"iPhone 16" and "iPhone 17" have the same target, dark',
    );
  });

  it.each(['udid', 'deviceName', 'target'])('takes the place of %s', (key) => {
    expect(parse({ devices: ['iPhone 16'], [key]: 'x' })).toBe(
      `devices takes the place of ${key}: leave ${key} out`,
    );
    expect(parse({ [key]: 'x' })).toBeUndefined();
  });
});
