import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import KeyboardShortcuts from './KeyboardShortcuts';

describe('KeyboardShortcuts', () => {
  it('closes with Escape and outside click', async () => {
    render(
      <div>
        <KeyboardShortcuts />
        <button type="button">Outside</button>
      </div>
    );

    const toggle = screen.getByRole('button', { name: /shortcuts/i });
    await userEvent.click(toggle);
    expect(screen.getByText('Start or stop timer')).toBeInTheDocument();
    expect(screen.getAllByText('Option').length).toBeGreaterThan(0);
    expect(screen.getByText('Save completed entry or changes')).toBeInTheDocument();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByText('Start or stop timer')).not.toBeInTheDocument();

    await userEvent.click(toggle);
    expect(screen.getByText('Start or stop timer')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByText('Start or stop timer')).not.toBeInTheDocument();
  });
});
