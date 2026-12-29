import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Button } from './Button.tsx';
import { buttonClass } from './button-class.ts';
import { CopyButton } from './CopyButton.tsx';
import { IconButton } from './IconButton.tsx';

describe('Button', () => {
  it('wears its variant and size, as a link does with buttonClass', () => {
    render(
      <Button variant="primary" size="small" className="approve">
        Go
      </Button>,
    );

    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass('button primary small approve', {
      exact: true,
    });
    expect(buttonClass()).toBe('button');
    expect(buttonClass({ variant: 'ghost', size: 'large' })).toBe('button ghost large');
  });

  it('explains itself on keyboard focus too, when it has a tooltip', () => {
    render(<Button tooltip="Approve (a)">Approve</Button>);
    const button = screen.getByRole('button', { name: 'Approve' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    act(() => {
      button.focus();
    });

    expect(screen.getByRole('tooltip')).toHaveTextContent('Approve (a)');
    expect(button).toHaveAccessibleDescription('Approve (a)');
    // Pressed from the keyboard: what it does is known by now.
    fireEvent.click(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('does nothing while busy, and keeps focus', () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    button.focus();
    fireEvent.click(button);

    rerender(
      <Button busy onClick={onClick}>
        Save
      </Button>,
    );
    fireEvent.click(button);

    expect(onClick).toHaveBeenCalledOnce();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('IconButton', () => {
  it('is named by its label, and does nothing while busy', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <IconButton label="Close" onClick={onClick}>
        x
      </IconButton>,
    );
    const button = screen.getByRole('button', { name: 'Close' });
    expect(button).toHaveClass('icon-button', { exact: true });
    fireEvent.click(button);

    rerender(
      <IconButton label="Close" className="tool" busy onClick={onClick}>
        x
      </IconButton>,
    );
    fireEvent.click(button);

    expect(onClick).toHaveBeenCalledOnce();
    expect(button).toHaveClass('icon-button tool', { exact: true });
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it('is described by a tooltip that says more than the label', () => {
    render(
      <IconButton label="Fit" tooltip="Fit to the pane">
        x
      </IconButton>,
    );
    const button = screen.getByRole('button', { name: 'Fit' });
    expect(button).not.toHaveAccessibleDescription();

    fireEvent.pointerEnter(button);

    expect(button).toHaveAccessibleDescription('Fit to the pane');
  });
});

describe('CopyButton', () => {
  const clipboard = (writeText: () => Promise<void>): ReturnType<typeof vi.fn> => {
    const write = vi.fn(writeText);
    vi.stubGlobal('navigator', { clipboard: { writeText: write } });
    return write;
  };
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('copies the text and says so', async () => {
    const write = clipboard(() => Promise.resolve());
    render(<CopyButton text="secret" label="Copy the token" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    fireEvent.click(screen.getByRole('button', { name: 'Copy the token' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Copied');
    });
    expect(write).toHaveBeenCalledWith('secret');
  });

  it('says so when the browser refuses', async () => {
    clipboard(() => Promise.reject(new Error('denied')));
    render(<CopyButton text="secret" label="Copy the token" />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy the token' }));
      await Promise.resolve();
    });

    expect(screen.getByRole('status')).toHaveTextContent('Could not copy');
  });
});
