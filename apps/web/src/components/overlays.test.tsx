import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { type ReactElement, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Dialog, Drawer } from './Dialog.tsx';
import { Menu, MenuChoice, MenuItem } from './Menu.tsx';
import { SidebarLayout } from './SidebarLayout.tsx';
import { Tooltip } from './Tooltip.tsx';

/** Presses a key where focus is, as a keyboard does. */
function press(key: string): void {
  fireEvent.keyDown(document.activeElement ?? document.body, { key });
}

/** A button with a tooltip. */
const showNext = (): HTMLElement => {
  render(
    <Tooltip text="Next (j)">
      {(describedBy) => (
        <button type="button" aria-describedby={describedBy}>
          Next
        </button>
      )}
    </Tooltip>,
  );
  return screen.getByRole('button', { name: 'Next' });
};

describe('Tooltip', () => {
  it('shows while the pointer is over the control, and describes it', () => {
    const button = showNext();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.pointerEnter(button);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Next (j)');
    expect(button).toHaveAccessibleDescription('Next (j)');

    fireEvent.pointerLeave(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows on keyboard focus and goes with it', () => {
    const button = showNext();

    act(() => {
      button.focus();
    });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    act(() => {
      button.blur();
    });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('closes on Escape, which then does nothing else, and on a press', () => {
    const button = showNext();
    const pageKeys = vi.fn();
    window.addEventListener('keydown', pageKeys);

    fireEvent.pointerEnter(button);
    press('a');
    expect(pageKeys).toHaveBeenCalledOnce();
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    press('Escape');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(pageKeys).toHaveBeenCalledOnce();

    fireEvent.pointerEnter(button);
    fireEvent.pointerDown(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    window.removeEventListener('keydown', pageKeys);
  });
});

describe('Tooltip on screen', () => {
  it('stays away from a finger', () => {
    const button = showNext();

    fireEvent.pointerEnter(button, { pointerType: 'touch' });

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('goes above a control at the bottom of the window, and stays inside its edges', () => {
    const button = showNext();
    const box = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function rect(this: HTMLElement) {
        return this.getAttribute('role') === 'tooltip'
          ? new DOMRect(0, 0, 100, 20)
          : new DOMRect(0, window.innerHeight - 30, 30, 30);
      });

    fireEvent.pointerEnter(button);

    expect(screen.getByRole('tooltip')).toHaveStyle({
      left: '6px',
      top: `${String(window.innerHeight - 30 - 6 - 20)}px`,
    });
    box.mockRestore();
  });
});

function DialogPage({ drawer = false }: { readonly drawer?: boolean }): ReactElement {
  const [open, setOpen] = useState(false);
  const Kind = drawer ? Drawer : Dialog;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open
      </button>
      {open ? (
        <Kind
          title="Settings"
          onClose={() => {
            setOpen(false);
          }}
        >
          <p>Content</p>
        </Kind>
      ) : null}
    </>
  );
}

describe.each([false, true])('Dialog (drawer: %s)', (drawer) => {
  const open = (): HTMLElement => {
    render(<DialogPage drawer={drawer} />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    return screen.getByRole('dialog', { name: 'Settings' });
  };

  it('starts at its title, so that no tooltip opens over it', () => {
    const dialog = open();

    expect(within(dialog).getByRole('heading', { name: 'Settings' })).toHaveFocus();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('closes with its button and gives focus back', () => {
    const dialog = open();
    expect(dialog).toHaveTextContent('Content');

    const close = within(dialog).getByRole('button', { name: 'Close' });
    close.focus();
    fireEvent.click(close);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
  });

  it('closes on Escape, which a browser turns into a cancel event', () => {
    const dialog = open();

    fireEvent(dialog, new Event('cancel', { cancelable: true }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes on a press beside it, not on one inside', () => {
    const dialog = open();

    const content = within(dialog).getByText('Content');
    fireEvent.pointerDown(content);
    fireEvent.click(content);
    expect(dialog).toBeInTheDocument();
    // Pressed inside and let go outside, as when selecting text: the browser clicks the dialog.
    fireEvent.pointerDown(content);
    fireEvent.click(dialog);
    expect(dialog).toBeInTheDocument();

    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('holds the tooltips of its own controls, which it would cover elsewhere', () => {
    const dialog = open();

    fireEvent.pointerEnter(within(dialog).getByRole('button', { name: 'Close' }));

    expect(within(dialog).getByRole('tooltip')).toHaveTextContent('Close');
  });
});

const onSelect = vi.fn();
const onChange = vi.fn();
const openMenu = (): HTMLElement => {
  onSelect.mockReset();
  onChange.mockReset();
  render(
    <>
      <Menu label="Account" trigger="octocat">
        <MenuChoice
          label="Theme"
          options={[
            { id: 'light', label: 'Light' },
            { id: 'dark', label: 'Dark' },
          ]}
          value="light"
          onChange={onChange}
        />
        <MenuItem onSelect={onSelect}>Sign out</MenuItem>
      </Menu>
      <p>Elsewhere</p>
    </>,
  );
  const button = screen.getByRole('button', { name: 'Account' });
  button.focus();
  fireEvent.click(button);
  return button;
};

describe('Menu', () => {
  it('moves into the window when its button is too far left for it', () => {
    const box = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    box.mockReturnValue(DOMRect.fromRect({ x: -49, width: 220 }));
    openMenu();
    expect(screen.getByRole('menu').style.translate).toBe('57px');
    cleanup();

    box.mockReturnValue(DOMRect.fromRect({ x: 100, width: 220 }));
    openMenu();
    expect(screen.getByRole('menu').style.translate).toBe('');
    box.mockRestore();
  });

  it('opens on its first item, and the arrows, Home and End move through all of them', () => {
    const button = openMenu();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const [light, dark, signOut] = ['Light', 'Dark']
      .map((name) => screen.getByRole('menuitemradio', { name }))
      .concat(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(light).toHaveFocus();

    press('ArrowDown');
    expect(dark).toHaveFocus();
    press('End');
    expect(signOut).toHaveFocus();
    press('ArrowDown');
    expect(light).toHaveFocus();
    press('ArrowUp');
    expect(signOut).toHaveFocus();
    press('ArrowUp');
    expect(dark).toHaveFocus();
    press('Home');
    expect(light).toHaveFocus();
  });

  it('keeps its keys from the page', () => {
    const pageKeys = vi.fn();
    window.addEventListener('keydown', pageKeys);
    openMenu();

    press('a');
    press('Escape');

    expect(pageKeys).not.toHaveBeenCalled();
    window.removeEventListener('keydown', pageKeys);
  });
});

describe('Menu closing', () => {
  it.each(['Escape', 'Tab'])('closes on %s, with focus back on its button', (key) => {
    const button = openMenu();

    press(key);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('closes on an action, and stays for a choice', () => {
    const button = openMenu();

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }));
    expect(onChange).toHaveBeenCalledWith('dark');
    expect(screen.getByRole('menuitemradio', { name: 'Light' })).toBeChecked();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('closes on a press outside, not on one inside, and opens with the down arrow', () => {
    const button = openMenu();

    fireEvent.pointerDown(screen.getByRole('menu'));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByText('Elsewhere'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    button.focus();
    press('ArrowUp');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    press('ArrowDown');
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });
});

describe('SidebarLayout', () => {
  it('opens the list as a drawer, which closes once a link in it is followed', () => {
    render(
      <SidebarLayout
        label="Stories"
        sidebar={
          <nav aria-label="List">
            <p>Button</p>
            <a href="#primary">Primary</a>
          </nav>
        }
      >
        {(toggle) => <main>{toggle}</main>}
      </SidebarLayout>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stories' }));
    const drawer = within(screen.getByRole('dialog', { name: 'Stories' }));
    fireEvent.click(drawer.getByText('Button'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(drawer.getByRole('link', { name: 'Primary' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Stories' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
