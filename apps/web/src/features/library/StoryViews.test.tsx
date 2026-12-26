import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { type StoryView, StoryViews } from './StoryViews.tsx';

const captures: StoryView = {
  id: 'captures',
  label: 'Captures',
  tools: <button type="button">Fit</button>,
  content: <p>the pictures</p>,
};
const interactive: StoryView = {
  id: 'interactive',
  label: 'Interactive',
  content: <p>the live story</p>,
};

describe('StoryViews', () => {
  it('shows the only view there is, without tabs, even when another was asked for', () => {
    render(<StoryViews views={[captures]} active="compare" onSelect={vi.fn()} />);

    expect(screen.getByText('the pictures')).toBeInTheDocument();
    expect(screen.queryByLabelText('View')).not.toBeInTheDocument();
  });

  it('mounts only the active view and its tools, and switches with the tabs', () => {
    const onSelect = vi.fn();
    render(<StoryViews views={[captures, interactive]} active="interactive" onSelect={onSelect} />);

    expect(screen.getByText('the live story')).toBeInTheDocument();
    expect(screen.queryByText('the pictures')).not.toBeInTheDocument();
    expect(screen.queryByText('Fit')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Captures'));
    expect(onSelect).toHaveBeenCalledWith('captures');
  });
});
