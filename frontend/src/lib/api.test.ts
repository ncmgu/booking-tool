import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportEntries } from './api';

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
