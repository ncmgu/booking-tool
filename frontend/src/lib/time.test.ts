import { describe, expect, it } from 'vitest';
import {
  breakSecondsFromDescription,
  formatDateTime,
  formatTime,
  localDateTimeValueForDayMinute,
  roundedBookingEnd,
  subtractDescriptionBreaks,
  timeSpanTagFromDescription
} from './time';

describe('time formatting', () => {
  it('uses 24-hour time without AM or PM', () => {
    const value = '2026-07-22T13:05:00Z';

    expect(formatTime(value, 'Europe/Zurich')).toBe('15:05');
    expect(formatDateTime(value, 'Europe/Zurich')).toContain('15:05');
    expect(formatDateTime(value, 'Europe/Zurich')).not.toMatch(/\b(AM|PM)\b/i);
  });

  it('keeps an active booking block at least one slot long', () => {
    expect(
      roundedBookingEnd('2026-07-22T06:45:00Z', new Date('2026-07-22T06:40:00Z')).toISOString()
    ).toBe('2026-07-22T07:00:00.000Z');
  });
});

describe('pause tags', () => {
  it('extracts break duration from P time tags', () => {
    expect(breakSecondsFromDescription('Deployment [P12001300] cleanup')).toBe(3600);
    expect(breakSecondsFromDescription('[P10151045] [P12001300]')).toBe(5400);
  });

  it('ignores invalid or non-forward P time tags', () => {
    expect(breakSecondsFromDescription('[P12601300] [P13001200] [P25002600]')).toBe(0);
  });

  it('subtracts pause tags without allowing negative work time', () => {
    expect(subtractDescriptionBreaks(8 * 60 * 60, 'Worked on rollout [P12001300]')).toBe(7 * 60 * 60);
    expect(subtractDescriptionBreaks(30 * 60, 'Short task [P12001300]')).toBe(0);
  });
});

describe('time span tags', () => {
  it('extracts a manual-entry time span from T time tags', () => {
    expect(timeSpanTagFromDescription('Build login [T08001200]')).toEqual({
      tag: '[T08001200]',
      startMinutes: 8 * 60,
      endMinutes: 12 * 60
    });
  });

  it('ignores invalid or non-forward T time tags', () => {
    expect(timeSpanTagFromDescription('[T08601200] [T12000800] [T25002600]')).toBeNull();
  });

  it('formats local datetime values for parsed day minutes', () => {
    expect(localDateTimeValueForDayMinute('2026-07-22', 8 * 60)).toBe('2026-07-22T08:00');
    expect(localDateTimeValueForDayMinute('2026-07-22', 24 * 60)).toBe('2026-07-23T00:00');
  });
});
