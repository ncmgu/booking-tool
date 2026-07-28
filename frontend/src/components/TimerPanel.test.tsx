import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TimerPanel from './TimerPanel';
import type { TimeEntry } from '../lib/types';
import { renderWithClient } from '../test/utils';
import { todayInZone } from '../lib/time';

const activeEntry: TimeEntry = {
  id: 7,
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
  ended_at: null,
  rough_notes: 'building export flow',
  generated_text: null,
  final_text: 'building export flow',
  is_running: true,
  exported_at: null,
  created_at: '2026-07-22T08:10:00Z',
  updated_at: '2026-07-22T08:00:00Z',
  duration_seconds: 0
};

const activeEntryWithoutProject: TimeEntry = {
  ...activeEntry,
  project_id: null,
  project: null
};

describe('TimerPanel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('renders an active timer with project and controls', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-22T08:10:00Z'));

    renderWithClient(
      <TimerPanel
        activeEntry={activeEntry}
        timezone="Europe/Zurich"
        isBusy={false}
        roughNoteSuggestions={[]}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        onManualEntry={vi.fn()}
      />
    );

    expect(screen.getByText('Active timer')).toBeInTheDocument();
    expect(screen.getByText('00:00:00')).toBeInTheDocument();
    expect(screen.getByText('Booking block 10:00-10:15 | 15m')).toBeInTheDocument();
    expect(screen.getByText('DLZH123456 - Example Customer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop timer' })).toBeEnabled();
  });

  it('toggles the completed-entry form with Option+M', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    );

    renderWithClient(
      <TimerPanel
        activeEntry={null}
        timezone="Europe/Zurich"
        isBusy={false}
        roughNoteSuggestions={[]}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        onManualEntry={vi.fn()}
      />
    );

    expect(screen.queryByLabelText('Start time')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'm', code: 'KeyM', altKey: true });

    expect(screen.getByLabelText('Start time')).toBeInTheDocument();
  });

  it('focuses the project field with Option+Q', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    );

    renderWithClient(
      <TimerPanel
        activeEntry={null}
        timezone="Europe/Zurich"
        isBusy={false}
        roughNoteSuggestions={[]}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        onManualEntry={vi.fn()}
      />
    );

    fireEvent.keyDown(window, { key: 'q', code: 'KeyQ', altKey: true });

    expect(screen.getByLabelText('Project/account')).toHaveFocus();
  });

  it('starts the timer with Option+T while typing rough notes', async () => {
    const onStart = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    );

    renderWithClient(
      <TimerPanel
        activeEntry={null}
        timezone="Europe/Zurich"
        isBusy={false}
        roughNoteSuggestions={[]}
        onStart={onStart}
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        onManualEntry={vi.fn()}
      />
    );

    await userEvent.type(screen.getByLabelText('Project/account'), 'DL25-00486 - Internal Platform');
    const roughNotes = screen.getByLabelText('Rough notes');
    await userEvent.type(roughNotes, 'fixed deployment');

    fireEvent.keyDown(roughNotes, { key: 't', code: 'KeyT', altKey: true });

    await waitFor(() => expect(onStart).toHaveBeenCalledWith('DL25-00486 - Internal Platform', 'fixed deployment'));
  });

  it('starts the timer without a project', async () => {
    const onStart = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    );

    renderWithClient(
      <TimerPanel
        activeEntry={null}
        timezone="Europe/Zurich"
        isBusy={false}
        roughNoteSuggestions={[]}
        onStart={onStart}
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        onManualEntry={vi.fn()}
      />
    );

    await userEvent.type(screen.getByLabelText('Rough notes'), 'triage before project is known');
    await userEvent.click(screen.getByRole('button', { name: 'Start timer' }));

    expect(onStart).toHaveBeenCalledWith(null, 'triage before project is known');
  });

  it('saves the completed-entry form with Option+S while typing rough notes', async () => {
    const onManualEntry = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    );

    renderWithClient(
      <TimerPanel
        activeEntry={null}
        timezone="Europe/Zurich"
        isBusy={false}
        roughNoteSuggestions={[]}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        onManualEntry={onManualEntry}
      />
    );

    await userEvent.type(screen.getByLabelText('Project/account'), 'DL25-00486 - Internal Platform');
    fireEvent.keyDown(window, { key: 'm', code: 'KeyM', altKey: true });
    const roughNotes = screen.getByLabelText('Rough notes');
    await userEvent.type(roughNotes, 'prepared dashboard');

    fireEvent.keyDown(roughNotes, { key: 's', code: 'KeyS', altKey: true });

    await waitFor(() =>
      expect(onManualEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          project_display_name: 'DL25-00486 - Internal Platform',
          rough_notes: 'prepared dashboard',
          final_text: 'prepared dashboard'
        })
      )
    );
  });

  it('opens the completed-entry form from a T time-span tag in rough notes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    );

    renderWithClient(
      <TimerPanel
        activeEntry={null}
        timezone="Europe/Zurich"
        isBusy={false}
        roughNoteSuggestions={[]}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        onManualEntry={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText('Rough notes'), { target: { value: 'Build login [T08001200]' } });

    const today = todayInZone('Europe/Zurich');
    expect(await screen.findByLabelText('Start time')).toHaveValue(`${today}T08:00`);
    expect(screen.getByLabelText('End time')).toHaveValue(`${today}T12:00`);
  });

  it('clears rough notes after stopping the timer', async () => {
    const onStop = vi.fn(async () => undefined);

    renderWithClient(
      <TimerPanel
        activeEntry={activeEntry}
        timezone="Europe/Zurich"
        isBusy={false}
        roughNoteSuggestions={[]}
        onStart={vi.fn()}
        onStop={onStop}
        onDiscard={vi.fn()}
        onManualEntry={vi.fn()}
      />
    );

    const roughNotes = screen.getByLabelText('Rough notes');
    expect(roughNotes).toHaveValue('building export flow');

    await userEvent.click(screen.getByRole('button', { name: 'Stop timer' }));

    expect(onStop).toHaveBeenCalledWith(7, 'DLZH123456 - Example Customer', 'building export flow');
    expect(roughNotes).toHaveValue('');
  });

  it('requires a project before stopping a project-less timer', async () => {
    const onStop = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    );

    renderWithClient(
      <TimerPanel
        activeEntry={activeEntryWithoutProject}
        timezone="Europe/Zurich"
        isBusy={false}
        roughNoteSuggestions={[]}
        onStart={vi.fn()}
        onStop={onStop}
        onDiscard={vi.fn()}
        onManualEntry={vi.fn()}
      />
    );

    expect(screen.getByText('No project selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop timer' })).toBeDisabled();

    await userEvent.type(screen.getByLabelText('Project/account'), 'DL25-00486 - Internal Platform');

    expect(screen.getByRole('button', { name: 'Stop timer' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Stop timer' }));

    expect(onStop).toHaveBeenCalledWith(7, 'DL25-00486 - Internal Platform', 'building export flow');
  });
});
