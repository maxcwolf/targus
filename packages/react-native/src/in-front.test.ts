import { describe, expect, it } from 'vitest';

import { app, deviceSays, mount } from '../test/captured-app.ts';

// An app can draw its first story while iOS still shows the home screen, so the CLI waits until the
// app says that it is in front (ADR 0065).

type Answer = (state: { app_state: string }) => void;

/** Give the app the module behind React Native's `AppState`, which answers `state` when it is let. */
function starts(state: string): { answer: () => void } {
  const asked: Answer[] = [];
  app.modules.AppState = {
    getCurrentAppState: (answer: Answer) => asked.push(answer),
    addListener: (event: string) => app.listenedTo.push(event),
  };
  return {
    answer: () => {
      for (const answer of asked) answer({ app_state: state });
    },
  };
}

const front = () => app.sent.filter(([event]) => event === 'targus/inFront');
const ready = () => app.sent.find(([event]) => event === 'targus/ready')?.[1];
const comes = (state: string) => deviceSays('appStateDidChange', { app_state: state });

describe('withTargus on whether the app is in front', () => {
  it('says so once the app has come to the front', async () => {
    const state = starts('inactive');
    await mount(() => null);
    state.answer();

    expect(ready()).toEqual({ tellsFront: true });
    expect(front()).toHaveLength(0);
    // Else React Native's native module sends nothing in an app that never uses `AppState`.
    expect(app.listenedTo).toContain('appStateDidChange');

    await comes('background');
    expect(front()).toHaveLength(0);
    await comes('active');
    expect(front()).toHaveLength(1);
  });

  it('says so once for an app that was in front before', async () => {
    const state = starts('active');
    await mount(() => null);
    state.answer();
    await comes('inactive');
    await comes('active');

    expect(front()).toHaveLength(1);
  });

  it('does not promise it in an app that cannot tell', async () => {
    await mount(() => null);

    expect(ready()).toEqual({});
    expect(front()).toHaveLength(0);
  });
});
