import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmButton } from './ConfirmButton.tsx';
import { CrashPanel } from './CrashPanel.tsx';
import { deviceLabel, formatPercent, platformLabel, plural } from './format.ts';
import { SnapshotImage } from './SnapshotImage.tsx';

describe('deviceLabel', () => {
  it('names the platform, then the device and the appearance when it is known', () => {
    const iPhone = { platform: 'ios', device: 'iPhone 16' } as const;

    expect(deviceLabel({ ...iPhone, appearance: 'dark' })).toBe('iOS · iPhone 16 · dark');
    expect(deviceLabel({ ...iPhone, appearance: null })).toBe('iOS · iPhone 16');
    expect(deviceLabel({ platform: 'web', device: 'Chromium', appearance: 'light' })).toBe(
      'Web · Chromium · light',
    );
    const ipad = { platform: 'ios', device: 'iPad', appearance: 'dark' } as const;
    expect(deviceLabel({ ...ipad, target: 'dark' })).toBe('iOS · iPad · dark');
    expect(deviceLabel({ ...ipad, target: 'tablet' })).toBe('iOS · iPad · dark · tablet');
    expect(platformLabel('android')).toBe('Android');
  });
});

describe('ConfirmButton', () => {
  it('needs a second click and can be cancelled', () => {
    const onConfirm = vi.fn();
    render(<ConfirmButton label="Go" confirmLabel="Confirm: go" onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: go' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument();
  });

  it('takes the keyboard along: to the confirmation, and back after Escape or an answer', () => {
    const { rerender } = render(
      <ConfirmButton label="Go" confirmLabel="Confirm" onConfirm={vi.fn()} />,
    );
    const focused = (): string | null | undefined => document.activeElement?.textContent;

    expect(document.body).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(focused()).toBe('Confirm');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Confirm' }), { key: 'Escape' });
    expect(focused()).toBe('Go');
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    rerender(<ConfirmButton label="Go" confirmLabel="Confirm" disabled onConfirm={vi.fn()} />);

    // There is nothing left to do, yet the place on the page is kept.
    expect(focused()).toBe('Go');
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
  });
});

describe('ConfirmButton look and states', () => {
  it('does nothing while busy', () => {
    render(<ConfirmButton label="Go" confirmLabel="Confirm" busy onConfirm={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
  });

  it('is primary by default and stays outlined through both steps as secondary', () => {
    const { unmount } = render(
      <ConfirmButton label="Go" confirmLabel="Confirm" onConfirm={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass('primary');
    unmount();

    render(
      <ConfirmButton
        label="Go"
        tooltip="Does the thing"
        confirmLabel="Confirm"
        variant="secondary"
        onConfirm={vi.fn()}
      />,
    );
    const first = screen.getByRole('button', { name: 'Go' });
    expect(first).not.toHaveClass('primary');
    fireEvent.pointerEnter(first);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Does the thing');
    fireEvent.click(first);
    expect(screen.getByRole('button', { name: 'Confirm' })).not.toHaveClass('primary');
  });
});

describe('format', () => {
  it('formats ratios and plurals', () => {
    expect(formatPercent(0.0123)).toBe('1.23%');
    expect(plural(1, 'change')).toBe('1 change');
    expect(plural(3, 'change')).toBe('3 changes');
  });
});

describe('CrashPanel', () => {
  it('shows a plain message and reloads on request', () => {
    const onReload = vi.fn();
    render(<CrashPanel onReload={onReload} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
    fireEvent.click(screen.getByRole('button', { name: 'Reload page' }));
    expect(onReload).toHaveBeenCalledOnce();
  });
});

describe('SnapshotImage', () => {
  const picture = (container: HTMLElement): HTMLImageElement => {
    const image = container.querySelector('img');
    if (!image) throw new Error('expected an img');
    return image;
  };

  it('tries once more when it fails, then names what is missing', () => {
    const { container } = render(<SnapshotImage src="/a.png" alt="" />);
    const first = picture(container);
    fireEvent.error(first);

    const second = picture(container);
    expect(second).not.toBe(first);
    expect(second).toHaveAttribute('src', '/a.png');
    fireEvent.error(second);

    expect(screen.getByRole('img', { name: 'Could not load this image' })).toBeInTheDocument();
    // It may be inside a link, where a button has no place.
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers the main picture of a page again, as often as it takes', () => {
    const onLoad = vi.fn();
    const onError = vi.fn();
    const { container } = render(
      <SnapshotImage main src="/a.png" alt="New" onLoad={onLoad} onError={onError} />,
    );
    fireEvent.error(picture(container));
    expect(onError).not.toHaveBeenCalled();
    fireEvent.error(picture(container));
    expect(onError).toHaveBeenCalledExactlyOnceWith('/a.png');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(picture(container)).toHaveClass('is-loading');
    fireEvent.error(picture(container));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.load(picture(container));

    expect(picture(container)).toHaveClass('is-loaded');
    expect(onLoad).toHaveBeenCalledOnce();
  });

  it('starts over, as a placeholder, when its src changes', () => {
    const { container, rerender } = render(<SnapshotImage src="/a.png" alt="Thumb" />);
    const first = picture(container);
    fireEvent.load(first);
    expect(first).toHaveClass('is-loaded');

    rerender(<SnapshotImage src="/b.png" alt="Thumb" />);

    expect(first).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Thumb' })).toHaveClass('is-loading');
  });
});

describe('formatPercent', () => {
  it('never says 0.00% of something that differs', () => {
    expect(formatPercent(0.0123)).toBe('1.23%');
    expect(formatPercent(0.000001)).toBe('<0.01%');
    expect(formatPercent(0)).toBe('0.00%');
  });
});
