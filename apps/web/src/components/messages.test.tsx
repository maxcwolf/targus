import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Banner } from './Banner.tsx';
import { EmptyState } from './EmptyState.tsx';
import { Kbd } from './Kbd.tsx';
import { PageTitle } from './PageTitle.tsx';
import { SearchInput } from './SearchInput.tsx';

describe('Banner', () => {
  it('is plain information, or an error that is announced with a way out', () => {
    const { container, rerender } = render(<Banner>Matches the baseline.</Banner>);
    expect(container.firstElementChild).toHaveClass('banner-info');

    rerender(
      <Banner
        tone="error"
        role="alert"
        label="Failed"
        action={<button type="button">Retry</button>}
      >
        Not saved.
      </Banner>,
    );
    const alert = screen.getByRole('alert', { name: 'Failed' });
    expect(alert).toHaveClass('banner-error');
    expect(alert).toHaveTextContent('Not saved.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('EmptyState', () => {
  it('says what is missing and what to do', () => {
    render(
      <EmptyState title="No builds yet">
        <p>Publish one.</p>
      </EmptyState>,
    );

    expect(screen.getByText('No builds yet')).toBeInTheDocument();
    expect(screen.getByText('Publish one.')).toBeInTheDocument();
  });
});

describe('Kbd', () => {
  it('is a kbd element', () => {
    render(<Kbd>j</Kbd>);

    expect(screen.getByText('j').tagName).toBe('KBD');
  });
});

describe('SearchInput', () => {
  it('reports what is typed, and Escape empties it', () => {
    const onChange = vi.fn();
    render(<SearchInput label="Find stories" value="but" onChange={onChange} />);
    const input = screen.getByRole('searchbox', { name: 'Find stories' });
    expect(input).toHaveAttribute('placeholder', 'Find stories');

    fireEvent.change(input, { target: { value: 'butt' } });
    fireEvent.keyDown(input, { key: 'a' });
    expect(onChange.mock.calls).toEqual([['butt']]);
    // fireEvent returns false when the default action, closing a dialog around it, was prevented.
    expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('leaves Escape alone when there is nothing to empty', () => {
    const onChange = vi.fn();
    render(<SearchInput label="Find stories" value="" onChange={onChange} />);

    expect(fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('PageTitle', () => {
  it('names the tab from its known parts, and puts the title back when it goes', () => {
    document.title = 'targus';
    const { rerender, unmount } = render(<PageTitle parts={['Build 12', undefined]} />);
    expect(document.title).toBe('Build 12 · targus');

    rerender(<PageTitle parts={['Build 12', 'demo']} />);
    expect(document.title).toBe('Build 12 · demo · targus');
    unmount();
    expect(document.title).toBe('targus');
  });
});
