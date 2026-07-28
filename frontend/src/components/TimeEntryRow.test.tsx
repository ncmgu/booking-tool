import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TimeEntryRow from './TimeEntryRow';
import type { ComponentProps } from 'react';
import type { TimeEntry } from '../lib/types';
import { renderWithClient } from '../test/utils';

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
  ended_at: '2026-07-22T08:15:00Z',
  rough_notes: 'old notes',
  generated_text: null,
  final_text: 'old notes',
  is_running: false,
  exported_at: null,
  created_at: '2026-07-22T08:00:00Z',
  updated_at: '2026-07-22T08:00:00Z',
  duration_seconds: 900
};

function renderRow(
  overrides: Partial<TimeEntry> = {},
  handlers: Partial<ComponentProps<typeof TimeEntryRow>> = {}
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  );

  return renderWithClient(
    <TimeEntryRow
      entry={{ ...entry, ...overrides }}
      selected={false}
      generating={false}
      timezone="Europe/Zurich"
      roughNoteSuggestions={[]}
      onToggleSelected={vi.fn()}
      onUpdate={vi.fn(async () => undefined)}
      onGenerate={vi.fn(async () => undefined)}
      onDelete={vi.fn(async () => undefined)}
      {...handlers}
    />
  );
}

describe('TimeEntryRow', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps final text unchanged when rough notes are edited', async () => {
    renderRow();

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const roughNotes = screen.getByLabelText('Rough notes');
    const finalText = screen.getByLabelText('Final booking text');

    await userEvent.clear(roughNotes);
    await userEvent.type(roughNotes, 'new notes from edit');

    expect(finalText).toHaveValue('old notes');
  });

  it('saves current rough notes before regenerating final text', async () => {
    const onUpdate = vi.fn<ComponentProps<typeof TimeEntryRow>['onUpdate']>(async () => undefined);
    const onGenerate = vi.fn<ComponentProps<typeof TimeEntryRow>['onGenerate']>(async () => undefined);
    renderRow({}, { onUpdate, onGenerate });

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const roughNotes = screen.getByLabelText('Rough notes');

    await userEvent.clear(roughNotes);
    await userEvent.type(roughNotes, 'new notes from edit');
    await userEvent.click(screen.getByRole('button', { name: 'Regenerate text' }));

    await waitFor(() => expect(onGenerate).toHaveBeenCalledWith(1));
    expect(onUpdate).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        project_display_name: 'DLZH123456 - Example Customer',
        rough_notes: 'new notes from edit'
      })
    );
    expect(onUpdate.mock.calls[0][1]).not.toHaveProperty('final_text');
  });

  it('shows a project type badge for known account prefixes', () => {
    renderRow({
      project: {
        ...entry.project!,
        account_code: 'DLSE123456',
        display_name: 'DLSE123456 - Support Customer'
      }
    });

    expect(screen.getByText('Support')).toBeInTheDocument();
  });

  it('saves an expanded completed entry with Option+S from a text field', async () => {
    const onUpdate = vi.fn<ComponentProps<typeof TimeEntryRow>['onUpdate']>(async () => undefined);
    renderRow({}, { onUpdate });

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const finalText = screen.getByLabelText('Final booking text');
    await userEvent.clear(finalText);
    await userEvent.type(finalText, 'updated booking text');

    fireEvent.keyDown(finalText, { key: 's', code: 'KeyS', altKey: true });

    await waitFor(() =>
      expect(onUpdate).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          final_text: 'updated booking text'
        })
      )
    );
  });
});
