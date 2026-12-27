import { type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import {
  app,
  ask,
  box,
  list,
  phone,
  render,
  screen,
  seen,
  usePhone,
  view,
} from '../test/surface-phone.ts';

usePhone();

const page = (h: number) => box({ y: 59, h });
const cut = { style: { overflow: 'hidden' } };
const absolute = { style: [[{ position: 'absolute' }]] };
/** Lists by the height of their content and of the part that shows it. */
const lists = (...sizes: [number, number][]) => ({
  lists: sizes.map(([content, shown]) => ({ content, shown, modal: false })),
});
const cases: [string, ReactNode, object][] = [
  ['a list', list({ y: 59, h: 759 }, 2240), lists([2240, 759])],
  ['a list that shows all it has', list({ y: 59, h: 759 }, 100), lists([100, 759])],
  [
    'a list with a refresh control, which comes before its content',
    view(
      'RCTScrollView',
      { y: 59, h: 759 },
      {},
      view('PullToRefreshView', { h: 60 }),
      view('RCTScrollContentView', { h: 1000 }),
    ),
    lists([1000, 759]),
  ],
  [
    'a list with a fixed height that goes past the edge',
    list({ y: 759, h: 300 }, 400),
    { below: 241, ...lists([400, 300]) },
  ],
  [
    'a list in a list, whose other content is the outer one`s',
    view(
      'RCTScrollView',
      { y: 59, h: 759 },
      {},
      view('RCTScrollContentView', { h: 2000 }, {}, page(2000), list({ y: 59, h: 150 }, 450)),
    ),
    lists([2000, 759], [450, 150]),
  ],
  ['a plain tall view', page(1000), { below: 241 }],
  ['content aligned to the bottom', box({ y: -141, h: 959 }), { above: 200 }],
  ['a view with no height of its own', box({ y: 2000, h: 0 }, {}, page(1000)), { below: 241 }],
  ['a clipped carousel', box({ y: 59, h: 200 }, cut, page(1200)), {}],
  [
    'a list in a clipped part',
    box({ y: 59, h: 200 }, { style: [cut.style, null] }, list({ y: 59, h: 200 }, 300)),
    lists([300, 200]),
  ],
  ['a collapsed accordion', box({ y: 59, h: 0 }, cut, list({ y: 59, h: 0 }, 1500)), {}],
  ['a decoration that bleeds off', box({ y: 700, h: 300 }, absolute), {}],
  ['what an absolute root holds', box({ y: 59, h: 759 }, absolute, page(1000)), { below: 241 }],
  ['a horizontal list', list({ y: 59, h: 200 }, 900, { horizontal: true }), {}],
  ['a horizontal list on Android', view('AndroidHorizontalScrollView', { y: 59, h: 200 }), {}],
  [
    'a closed drawer',
    box({ x: -300, w: 300, y: 59, h: 2000 }, {}, list({ x: -300, w: 300, h: 100 }, 900)),
    {},
  ],
  ['a list that never got any content', view('RCTScrollView', { y: 59, h: 100 }), {}],
  [
    'a native Modal',
    view(
      'RCTModalHostView',
      { h: screen },
      {},
      box({ h: screen }, {}, list({ h: screen }, 1959), box({ y: 800, h: 100 })),
    ),
    { modal: 48, lists: [{ content: 1959, shown: screen, modal: true }] },
  ],
  [
    'a list that iOS starts below the status bar',
    view('RCTScrollView', { y: 59, h: 759 }, {}, view('RCTScrollContentView', { y: 118, h: 740 })),
    lists([799, 759]),
  ],
  [
    'a list with insets',
    view(
      'RCTScrollView',
      { y: 59, h: 759 },
      { contentInset: { top: 100, bottom: 40 } },
      view('RCTScrollContentView', { y: 159, h: 700 }),
    ),
    lists([840, 759]),
  ],
  [
    'a list that was scrolled down',
    view('RCTScrollView', { y: 59, h: 300 }, {}, view('RCTScrollContentView', { y: -500, h: 900 })),
    lists([900, 300]),
  ],
  ['a native Modal that shows all it has', view('RCTModalHostView', { h: screen }), { modal: 0 }],
];

describe('what counts as hidden', () => {
  it.each(cases)('%s', async (_name, story, hidden) => {
    await render(app('a--b', story));

    expect(await ask('a--b')).toMatchObject({ ...seen, ...hidden });
  });

  it('does not depend on how far the story is moved up', async () => {
    const tall = box((height) => ({ y: 59, h: height + 7 }), {}, list({ y: 59, h: 300 }, 400));
    await render(app('a--b', tall));

    const still = await ask('a--b', 2000);
    expect(await ask('a--b', 2000, 777)).toEqual(still);
  });
});

/** A view that fills the page, moved down by its transform. */
const moved = (by: number, ...children: ReactNode[]) =>
  box(
    { y: 59 + by, h: 759 },
    {
      style: { position: 'absolute', transform: [{ scale: 1 }, { translateY: by }] },
      testID: 'sheet',
    },
    ...children,
  );

const root = (...children: ReactNode[]) => box({ y: 59, h: 759 }, {}, ...children);
const inset = { style: { position: 'absolute' }, testID: 'sheet' };
const long = list({ y: 59, h: 5000 }, 5000);
const waiting: [string, ReactNode][] = [
  ['a sheet that is moved down by the height of the window', moved(screen, long)],
  ['a sheet right below its page', box({ y: 818, h: 400 }, inset, long)],
  ['a toast right above its page', box({ y: -1, h: 60 }, inset, long)],
  [
    'a bar that is moved out of the screen',
    box({ y: 918, h: 50 }, { style: { transform: [{ translateY: 150 }] }, testID: 'sheet' }),
  ],
];

describe('what waits above or below the screen', () => {
  it.each(waiting)('is not hidden content: %s', async (_name, sheet) => {
    await render(app('a--b', root(sheet)));

    expect(await ask('a--b')).toMatchObject(seen);
  });

  it.each(waiting)('is not in the picture of a page that grows: %s', async (_name, sheet) => {
    await render(app('a--b', root(list({ y: 59, h: 759 }, 1700), sheet)));
    await ask('a--b');
    expect(phone.opacity).toEqual({});

    expect(await ask('a--b', 1800)).toMatchObject({ ...seen, ...lists([1700, 759]) });
    expect(phone.opacity).toEqual({ sheet: 0 });
    await ask('a--b');
    expect(phone.opacity).toEqual({ sheet: 1 });
  });

  it('gets the opacity back that it had', async () => {
    const style = { position: 'absolute', opacity: 0.5 };
    await render(app('a--b', root(page(1700), box({ y: 900, h: 90 }, { style, testID: 'sheet' }))));
    await ask('a--b');
    await ask('a--b', 1800);
    await render(app('a--c', page(10)));

    expect(phone.opacity).toEqual({ sheet: 0.5 });
  });
});

describe('what is far down, but not waiting', () => {
  it.each<[string, ReactNode, object]>([
    [
      'on a long page',
      box({ y: 59, h: 3000 }, {}, box({ y: 1200, h: 50 }, inset, page(1200))),
      { below: 2241 },
    ],
    [
      'in a view without a height',
      box({ y: 59, h: 3000 }, {}, box({ y: 1200, h: 0 }, {}, box({ y: 1200, h: 50 }, inset))),
      { below: 2241 },
    ],
    [
      'in a list, whose cells may be absolute',
      view(
        'RCTScrollView',
        { y: 59, h: 759 },
        {},
        view('RCTScrollContentView', { y: 59, h: 3000 }, {}, box({ y: 1200, h: 50 }, inset)),
      ),
      lists([3000, 759]),
    ],
  ])('is left as it is: %s', async (_name, story, hidden) => {
    await render(app('a--b', story));

    expect(await ask('a--b')).toMatchObject({ ...seen, ...hidden });
    await ask('a--b', 3000);
    expect(phone.opacity).toEqual({});
  });
});
