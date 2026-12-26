import { type ReactElement, useState } from 'react';

import { Dialog } from '../../components/Dialog.tsx';
import { Kbd } from '../../components/Kbd.tsx';
import { setSingleKeys, singleKeysOn } from '../../components/single-keys.ts';
import { useFeature } from '../auth/index.ts';

interface Shortcut {
  readonly keys: readonly string[];
  readonly does: string;
  /** The feature it belongs to, when that can be off. */
  readonly feature?: 'comments';
}

const groups: readonly { readonly title: string; readonly shortcuts: readonly Shortcut[] }[] = [
  {
    title: 'Reviewing a snapshot',
    shortcuts: [
      { keys: ['a'], does: 'Approve' },
      { keys: ['d'], does: 'Deny' },
      { keys: ['u'], does: 'Undo the decision on this story, or else the last one' },
      { keys: ['j', '→'], does: 'Next snapshot' },
      { keys: ['k', '←'], does: 'Previous snapshot' },
      { keys: ['1'], does: 'One image at a time; again, the other one' },
      { keys: ['2'], does: 'Baseline and new side by side' },
      { keys: ['3'], does: 'Mark the changed pixels' },
      { keys: ['s'], does: 'Switch between baseline and new, in 1 up' },
      { keys: ['c'], does: 'Zoom to the change, then to the next one' },
      { keys: ['m'], does: 'Write a comment', feature: 'comments' },
      { keys: ['+', '-'], does: 'Zoom in and out' },
      { keys: ['0'], does: 'Fit the image to the pane' },
      { keys: ['Esc'], does: 'Close the comments', feature: 'comments' },
      { keys: ['Esc'], does: 'Back to the build' },
    ],
  },
  {
    title: 'In the library',
    shortcuts: [
      { keys: ['j', '→'], does: 'Next story' },
      { keys: ['k', '←'], does: 'Previous story' },
      { keys: ['Esc'], does: 'Back to all stories' },
    ],
  },
  { title: 'Anywhere', shortcuts: [{ keys: ['?'], does: 'Show this list' }] },
];

/** Turns off the shortcuts that are a key alone, for this browser. */
function SingleKeysSwitch(): ReactElement {
  const [on, setOn] = useState(singleKeysOn);
  return (
    <label className="single-keys">
      <input
        type="checkbox"
        checked={on}
        onChange={(event) => {
          setSingleKeys(event.target.checked);
          setOn(event.target.checked);
        }}
      />
      <span>
        <strong>Single-key shortcuts</strong>
        <span className="muted">
          Turn off if you speak to your computer, or press keys by accident. The arrows and Esc keep
          working, and this list stays in the menu under your name.
        </span>
      </span>
    </label>
  );
}

/** Every keyboard shortcut of the app, by where it works. */
export function ShortcutsDialog({ onClose }: { readonly onClose: () => void }): ReactElement {
  const comments = useFeature('comments');
  const isOn = ({ feature }: Shortcut): boolean => feature === undefined || comments;
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      {groups.map(({ title, shortcuts }) => (
        <section key={title}>
          <h3 className="shortcuts-group">{title}</h3>
          <dl className="shortcut-list">
            {shortcuts.filter(isOn).map(({ keys, does }) => (
              <div key={does} className="shortcut">
                <dt>
                  {keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </dt>
                <dd>{does}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <SingleKeysSwitch />
    </Dialog>
  );
}
