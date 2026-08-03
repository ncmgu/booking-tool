import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportEntries, generateText, startTimer, stopTimer, updateSystemInstruction } from './api';

const timeEntryResponse = {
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
  rough_notes: 'notes',
  generated_text: 'text',
  final_text: 'text',
  is_running: false,
  exported_at: null,
  created_at: '2026-07-22T08:00:00Z',
  updated_at: '2026-07-22T08:00:00Z',
  duration_seconds: 900
};

describe('exportEntries', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('uses the filename from the export response header', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('BEGIN:VCALENDAR', {
          status: 200,
          headers: {
            'Content-Disposition': 'attachment; filename="time-bookings-2026-07-22.ics"'
          }
        })
      )
    );

    const result = await exportEntries([1]);

    expect(result.filename).toBe('time-bookings-2026-07-22.ics');
  });

  it('falls back to a current-date filename when the header is not visible', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 22, 14, 0, 0));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('BEGIN:VCALENDAR', { status: 200 })));

    const result = await exportEntries([1]);

    expect(result.filename).toBe('time-bookings-2026-07-22.ics');
  });
});

describe('generateText', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lets the backend resolve the saved system instruction', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify(timeEntryResponse),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await generateText(1);

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/time-entries/1/generate-text',
      expect.objectContaining({
        method: 'POST'
      })
    );
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('body');
  });

  it('sends a per-request system instruction when provided', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify(timeEntryResponse),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await generateText(1, 'Custom prompt');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/time-entries/1/generate-text',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ system_instruction: 'Custom prompt' })
      })
    );
  });
});

describe('timer project payloads', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts a timer without a project', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ...timeEntryResponse, project_id: null, project: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await startTimer(null, 'notes before project');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/time-entries/start',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ project_display_name: null, rough_notes: 'notes before project' })
      })
    );
  });

  it('stops a timer with the selected project', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(timeEntryResponse), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );
    vi.stubGlobal('fetch', fetchMock);

    await stopTimer(1, 'DLZH123456 - Example Customer', 'final notes');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/time-entries/1/stop',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          project_display_name: 'DLZH123456 - Example Customer',
          rough_notes: 'final notes',
          confirm_overlap: false
        })
      })
    );
  });
});

describe('updateSystemInstruction', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists a system instruction override', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ system_instruction: 'Custom prompt', is_custom: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await updateSystemInstruction('Custom prompt');

    expect(result).toEqual({ system_instruction: 'Custom prompt', is_custom: true });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings/system-instruction',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ system_instruction: 'Custom prompt' })
      })
    );
  });
});
