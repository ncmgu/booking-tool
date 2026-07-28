import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import TodayEntries from './TodayEntries';
import type { TimeEntry } from '../lib/types';

function makeEntry(id: number): TimeEntry {
  return {
    id,
    project_id: id,
    project: {
      id,
      account_code: 'DLZH123456',
      customer_name: 'Example Customer',
      display_name: `DLZH123456 - Example Customer ${id}`,
      is_archived: false,
      created_at: '2026-07-22T08:00:00Z',
      last_used_at: '2026-07-22T08:00:00Z'
    },
    started_at: '2026-07-22T08:00:00Z',
    ended_at: '2026-07-22T08:15:00Z',
    rough_notes: 'tested export',
    generated_text: null,
    final_text: 'tested export',
    is_running: false,
    exported_at: null,
    created_at: '2026-07-22T08:00:00Z',
    updated_at: '2026-07-22T08:00:00Z',
    duration_seconds: 900
  };
}

describe('TodayEntries', () => {
  it('offers a select all checkbox for export selection', async () => {
    const onToggleAllSelected = vi.fn();
    render(
      <TodayEntries
        entries={[makeEntry(1), makeEntry(2)]}
        totalSeconds={1800}
        selectedIds={new Set()}
        generatingIds={new Set()}
        timezone="Europe/Zurich"
        roughNoteSuggestions={[]}
        onToggleSelected={vi.fn()}
        onToggleAllSelected={onToggleAllSelected}
        onUpdate={vi.fn()}
        onGenerate={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));

    expect(onToggleAllSelected).toHaveBeenCalledWith(true);
  });

  it('shows the total booked work time for today', () => {
    render(
      <TodayEntries
        entries={[makeEntry(1), makeEntry(2)]}
        totalSeconds={1800}
        selectedIds={new Set()}
        generatingIds={new Set()}
        timezone="Europe/Zurich"
        roughNoteSuggestions={[]}
        onToggleSelected={vi.fn()}
        onToggleAllSelected={vi.fn()}
        onUpdate={vi.fn()}
        onGenerate={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByText('Total today')).toBeInTheDocument();
    expect(screen.getByText('30m')).toBeInTheDocument();
  });

  it('selects an entry when its row summary is clicked', async () => {
    const onToggleSelected = vi.fn();
    render(
      <TodayEntries
        entries={[makeEntry(1)]}
        totalSeconds={900}
        selectedIds={new Set()}
        generatingIds={new Set()}
        timezone="Europe/Zurich"
        roughNoteSuggestions={[]}
        onToggleSelected={onToggleSelected}
        onToggleAllSelected={vi.fn()}
        onUpdate={vi.fn()}
        onGenerate={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    await userEvent.click(screen.getByText('tested export'));

    expect(onToggleSelected).toHaveBeenCalledWith(1);
  });
});
