interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const SLOT_SECONDS = 15 * 60;
const BREAK_TAG_PATTERN = /\[P(\d{2})(\d{2})(\d{2})(\d{2})\]/g;
const TIME_SPAN_TAG_PATTERN = /\[T(\d{2})(\d{2})(\d{2})(\d{2})\]/g;

export interface TimeSpanTag {
  tag: string;
  startMinutes: number;
  endMinutes: number;
}

const partFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timezone: string): Intl.DateTimeFormat {
  const cached = partFormatterCache.get(timezone);
  if (cached) {
    return cached;
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });
  partFormatterCache.set(timezone, formatter);
  return formatter;
}

function zonedParts(date: Date, timezone: string): ZonedParts {
  const parts = getFormatter(timezone).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second)
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function todayInZone(timezone: string): string {
  const parts = zonedParts(new Date(), timezone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

export function formatDateTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(new Date(value));
}

export function formatTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(new Date(value));
}

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(remainingSeconds)}`;
}

export function formatCompactDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) {
    return `${minutes}m`;
  }
  return `${hours}h ${pad(minutes)}m`;
}

function tagTimeToMinutes(hourText: string, minuteText: string): number | null {
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null;
  }
  if (hour === 24 && minute === 0) {
    return 24 * 60;
  }
  if (hour < 0 || hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

export function breakSecondsFromDescription(description: string): number {
  const seenTags = new Set<string>();
  let totalMinutes = 0;

  for (const match of description.matchAll(BREAK_TAG_PATTERN)) {
    const [tag, startHour, startMinute, endHour, endMinute] = match;
    if (seenTags.has(tag)) {
      continue;
    }
    seenTags.add(tag);

    const start = tagTimeToMinutes(startHour, startMinute);
    const end = tagTimeToMinutes(endHour, endMinute);
    if (start === null || end === null || end <= start) {
      continue;
    }
    totalMinutes += end - start;
  }

  return totalMinutes * 60;
}

export function subtractDescriptionBreaks(durationSeconds: number, description: string): number {
  return Math.max(0, durationSeconds - breakSecondsFromDescription(description));
}

export function timeSpanTagFromDescription(description: string): TimeSpanTag | null {
  for (const match of description.matchAll(TIME_SPAN_TAG_PATTERN)) {
    const [tag, startHour, startMinute, endHour, endMinute] = match;
    const start = tagTimeToMinutes(startHour, startMinute);
    const end = tagTimeToMinutes(endHour, endMinute);
    if (start === null || end === null || end <= start) {
      continue;
    }
    return { tag, startMinutes: start, endMinutes: end };
  }

  return null;
}

export function localDateTimeValueForDayMinute(day: string, minuteOfDay: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const daysToAdd = Math.floor(minuteOfDay / (24 * 60));
  const minutes = minuteOfDay % (24 * 60);
  const adjustedDate = new Date(Date.UTC(year, month - 1, date + daysToAdd));
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${adjustedDate.getUTCFullYear()}-${pad(adjustedDate.getUTCMonth() + 1)}-${pad(adjustedDate.getUTCDate())}T${pad(
    hour
  )}:${pad(minute)}`;
}

export function roundDurationUpToSlot(totalSeconds: number, slotSeconds = SLOT_SECONDS): number {
  if (totalSeconds <= 0) {
    return slotSeconds;
  }
  return Math.ceil(totalSeconds / slotSeconds) * slotSeconds;
}

export function roundDateUpToSlot(date: Date, slotSeconds = SLOT_SECONDS): Date {
  const slotMs = slotSeconds * 1000;
  return new Date(Math.ceil(date.getTime() / slotMs) * slotMs);
}

export function roundedBookingEnd(startedAt: string, now = new Date(), slotSeconds = SLOT_SECONDS): Date {
  const slotMs = slotSeconds * 1000;
  const start = new Date(startedAt);
  const roundedEnd = roundDateUpToSlot(now, slotSeconds);
  const minimumEnd = new Date(start.getTime() + slotMs);
  return roundedEnd > start ? roundedEnd : minimumEnd;
}

export function elapsedSecondsSince(startedAt: string, now = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(startedAt).getTime()) / 1000));
}

export function toDateTimeLocalValue(isoValue: string, timezone: string): string {
  const parts = zonedParts(new Date(isoValue), timezone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function zonedLocalToUtcIso(localValue: string, timezone: string): string {
  const [datePart, timePart] = localValue.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);
  const wallTime = Date.UTC(year, month - 1, day, hour, minute, 0);
  let utcGuess = wallTime;

  for (let index = 0; index < 4; index += 1) {
    const parts = zonedParts(new Date(utcGuess), timezone);
    const renderedWallTime = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    );
    const diff = renderedWallTime - wallTime;
    if (diff === 0) {
      break;
    }
    utcGuess -= diff;
  }

  return new Date(utcGuess).toISOString();
}
