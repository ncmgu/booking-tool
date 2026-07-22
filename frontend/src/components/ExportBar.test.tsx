import { screen } from '@testing-library/react';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ExportBar from './ExportBar';
import type { TimeEntry } from '../lib/types';

const entry: TimeEntry = {
  id: 1,
  project_id: 1,
  project: {
    id: 1,
    account_code: 'DLZH123456',
    customer_name: 'Example Customer',
    display_name: 'DLZH123456 - Example Customer',
    is_archived: false,
    created_at: '2026-07-22T08:00:00Z',
    last_used_at: '2026-07-22T08:00:00Z'
  },
  started_at: '2026-07-22T08:00:00Z',
  ended_at: '2026-07-22T09:00:00Z',
  rough_notes: 'tested export',
  generated_text: null,
  final_text: 'tested export',
  is_running: false,
  exported_at: null,
  created_at: '2026-07-22T08:00:00Z',
  updated_at: '2026-07-22T08:00:00Z',
  duration_seconds: 3600
};

describe('ExportBar', () => {
  it('disables export without selected entries', () => {
    render(
      <ExportBar
        selectedEntries={[]}
        isExporting={false}
        isDeleting={false}
        onExport={vi.fn()}
        onDeleteSelected={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: 'Export Outlook Calendar' })).toBeDisabled();
  });

  it('enables export when an entry is selected', () => {
    render(
      <ExportBar
        selectedEntries={[entry]}
        isExporting={false}
        isDeleting={false}
        onExport={vi.fn()}
        onDeleteSelected={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: 'Export Outlook Calendar' })).toBeEnabled();
  });

  it('disables selected-entry delete without selected entries', () => {
    render(
      <ExportBar
        selectedEntries={[]}
        isExporting={false}
        isDeleting={false}
        onExport={vi.fn()}
        onDeleteSelected={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: 'Delete selected' })).toBeDisabled();
  });

  it('runs selected-entry delete when entries are selected', async () => {
    const onDeleteSelected = vi.fn(async () => undefined);
    render(
      <ExportBar
        selectedEntries={[entry]}
        isExporting={false}
        isDeleting={false}
        onExport={vi.fn()}
        onDeleteSelected={onDeleteSelected}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Delete selected' }));

    expect(onDeleteSelected).toHaveBeenCalledOnce();
  });

  it('shows an animated preparing state while exporting', () => {
    render(
      <ExportBar
        selectedEntries={[entry]}
        isExporting={true}
        isDeleting={false}
        onExport={vi.fn()}
        onDeleteSelected={vi.fn()}
      />
    );

    expect(screen.getByRole('region', { name: 'Export actions' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Preparing calendar file...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exporting...' })).toBeDisabled();
  });
});
