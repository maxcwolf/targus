# @targus/react-native

The part of [targus](https://github.com/maxcwolf/targus#readme) that runs in the on-device Storybook
of a React Native app. targus captures every story in the simulator and shows your team what changed.

`npx @targus/cli init` installs this package and adds the lines below. By hand, in
`.rnstorybook/preview.tsx`:

```tsx
import { withTargus } from '@targus/react-native';

const preview = {
  // Last: it then also reports what your own decorators throw.
  decorators: [/* yours, */ withTargus],
};

export default preview;
```

| Export                            | What for                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------- |
| `withTargus`                      | Tells targus when a story is on screen, and what it threw if it is not                      |
| `isTargus()`                      | True in an app that targus launched, for example to freeze the clock                        |
| `onDevice(context)`               | Presses and types in a play function, which has no DOM on a device                          |
| `TargusParameters`                | The type of `parameters.targus`: dark mode, text sizes, delays, stories to skip             |
| `withTargusMetro`, from `./metro` | Lists the bundled files, so that `targus run --only-changed` knows what a change can affect |

It needs `@storybook/react-native` 10 or later, React 19 and React Native 0.79. Outside a capture it
does nothing you can see, so it can stay in the Storybook your team uses every day.

- [Prepare your app](https://github.com/maxcwolf/targus/blob/main/docs/guide/prepare-your-app.md)
- [Story parameters](https://github.com/maxcwolf/targus/blob/main/docs/reference/story-parameters.md)
- [Play functions](https://github.com/maxcwolf/targus/blob/main/docs/guide/play-functions.md)

## License

[MIT](https://github.com/maxcwolf/targus/blob/main/LICENSE)
