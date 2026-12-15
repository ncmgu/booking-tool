import { useEffect, useMemo, useRef } from 'react';
import TimeEntryRow from './TimeEntryRow';
import ProjectBadge from './ProjectBadge';
import type { EntryUpdatePayload, TimeEntry } from '../lib/types';
import { formatCompactDuration, todayInZone } from '../lib/time';

interface TodayEntriesProps {
  day?: string;
  entries: TimeEntry[];
  totalSeconds: number;
  selectedIds: Set<number>;
  generatingIds: Set<number>;
  timezone: string;
  roughNoteSuggestions: string[];
  onToggleSelected: (entryId: number) => void;
  onToggleAllSelected: (selected: boolean) => void;
  onUpdate: (entryId: number, payload: EntryUpdatePayload) => Promise<void>;
  onGenerate: (entryId: number) => Promise<void>;
  onDelete: (entryId: number) => Promise<void>;
}

interface MinuteRange {
  start: number;
  end: number;
}

interface AccountGroup {
  key: string;
  accountCode: string | null;
  displayName: string;
  entries: TimeEntry[];
  ranges: MinuteRange[];
  firstStart: number;
}

const SLOT_MINUTES = 15;
const DEFAULT_DAY_START = 8 * 60;
const DEFAULT_DAY_END = 18 * 60;

function minuteOnDay(value: string, day: string, timezone: string, endOfRange = false): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const localDay = `${values.year}-${values.month}-${values.day}`;
  if (localDay < day) return 0;
  if (localDay > day) return 24 * 60;
  const minute = Number(values.hour) * 60 + Number(values.minute);
  return endOfRange ? Math.min(24 * 60, minute) : Math.max(0, minute);
}

function mergeRanges(ranges: MinuteRange[]): MinuteRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: MinuteRange[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else if (range.end > range.start) {
      merged.push({ ...range });
    }
  }
  return merged;
}

function formatMinute(minute: number): string {
  const bounded = Math.max(0, Math.min(24 * 60, minute));
  return `${String(Math.floor(bounded / 60)).padStart(2, '0')}:${String(bounded % 60).padStart(2, '0')}`;
}

function dayInZone(value: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function rangeLabel(range: MinuteRange): string {
  return `${formatMinute(range.start)}–${formatMinute(range.end)}`;
}

function buildGroups(entries: TimeEntry[], day: string, timezone: string): AccountGroup[] {
  const groups = new Map<string, AccountGroup>();
  for (const entry of entries) {
    if (!entry.ended_at) continue;
    const accountCode = entry.project?.account_code ?? null;
    const key = accountCode ? `account:${accountCode}` : `entry:${entry.id}`;
    const start = minuteOnDay(entry.started_at, day, timezone);
    const end = minuteOnDay(entry.ended_at, day, timezone, true);
    const group = groups.get(key);
    if (group) {
      group.entries.push(entry);
      group.ranges.push({ start, end });
      group.firstStart = Math.min(group.firstStart, start);
    } else {
      groups.set(key, {
        key,
        accountCode,
        displayName: entry.project?.display_name ?? 'No project selected',
        entries: [entry],
        ranges: [{ start, end }],
        firstStart: start
      });
    }
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      entries: [...group.entries].sort((a, b) => a.started_at.localeCompare(b.started_at)),
      ranges: mergeRanges(group.ranges)
    }))
    .sort((a, b) => a.firstStart - b.firstStart || a.displayName.localeCompare(b.displayName));
}

function openRanges(ranges: MinuteRange[], start: number, end: number): MinuteRange[] {
  const occupied = mergeRanges(
    ranges
      .map((range) => ({ start: Math.max(start, range.start), end: Math.min(end, range.end) }))
      .filter((range) => range.end > range.start)
  );
  const gaps: MinuteRange[] = [];
  let cursor = start;
  for (const range of occupied) {
    if (range.start > cursor) gaps.push({ start: cursor, end: range.start });
    cursor = Math.max(cursor, range.end);
  }
  if (cursor < end) gaps.push({ start: cursor, end });
  return gaps;
}

function slotColumns(range: MinuteRange, start: number, slotCount: number): string {
  const first = Math.max(0, Math.floor((range.start - start) / SLOT_MINUTES));
  const last = Math.min(slotCount, Math.ceil((range.end - start) / SLOT_MINUTES));
  return `${first + 1} / ${Math.max(first + 2, last + 1)}`;
}

function DayTimeline({ groups }: { groups: AccountGroup[] }) {
  const allRanges = groups.flatMap((group) => group.ranges);
  const earliest = allRanges.length ? Math.min(...allRanges.map((range) => range.start)) : DEFAULT_DAY_START;
  const latest = allRanges.length ? Math.max(...allRanges.map((range) => range.end)) : DEFAULT_DAY_END;
  const start = Math.max(0, Math.min(DEFAULT_DAY_START, Math.floor(earliest / 60) * 60));
  const end = Math.min(24 * 60, Math.max(DEFAULT_DAY_END, Math.ceil(latest / 60) * 60));
  const slotCount = Math.max(1, Math.ceil((end - start) / SLOT_MINUTES));
  const free = openRanges(allRanges, start, end);
  const columns = `repeat(${slotCount}, minmax(0, 1fr))`;
  const ticks = Array.from({ length: Math.floor((end - start) / 60) + 1 }, (_, index) => start + index * 60);

  return (
    <section className="rounded-lg border border-line bg-surface p-4 sm:p-5" aria-label="Day schedule">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-semibold text-text">Day schedule</h3>
          <p className="mt-1 text-sm text-muted">One lane per account number; bookings are placed in local time.</p>
        </div>
        <p className="font-mono text-xs text-muted">{formatMinute(start)}–{formatMinute(end)}</p>
      </div>

      <div className="mt-5 overflow-x-auto pb-2">
        <div className="min-w-[42rem]">
          <div className="grid grid-cols-[9rem_minmax(0,1fr)] items-end gap-3">
            <span className="label">Account</span>
            <div className="relative h-6 text-[11px] text-muted">
              {ticks.map((tick) => {
                const position = ((tick - start) / (end - start)) * 100;
                const isEnd = tick === end;
                return (
                  <span
                    key={tick}
                    className={`absolute top-0 ${isEnd ? '-translate-x-full' : '-translate-x-1/2'}`}
                    style={{ left: `${position}%` }}
                  >
                    {formatMinute(tick)}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="mt-2 space-y-2">
            {groups.map((group) => (
              <div key={group.key} className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-medium text-text" title={group.accountCode ?? group.displayName}>
                    {group.accountCode ?? 'Unassigned'}
                  </p>
                  <p className="truncate text-[11px] text-muted" title={group.displayName}>{group.displayName}</p>
                </div>
                <div className="grid h-9 overflow-hidden rounded bg-ink" style={{ gridTemplateColumns: columns }}>
                  {Array.from({ length: slotCount }, (_, index) => (
                    <span
                      key={index}
                      aria-hidden="true"
                      className={`row-start-1 border-l ${index % 4 === 0 ? 'border-line/80' : 'border-line/30'}`}
                      style={{ gridColumn: `${index + 1}`, gridRow: 1 }}
                    />
                  ))}
                  {group.ranges.map((range, index) => {
                    const clipped = { start: Math.max(start, range.start), end: Math.min(end, range.end) };
                    const label = `${rangeLabel(clipped)} · ${group.accountCode ?? group.displayName}`;
                    return clipped.end > clipped.start ? (
                      <span
                        key={`${range.start}-${range.end}-${index}`}
                        className="z-10 my-1 min-w-0 overflow-hidden rounded border border-accent/70 bg-accent/75 px-1 text-center text-[10px] leading-6 text-ink"
                        style={{ gridColumn: slotColumns(clipped, start, slotCount), gridRow: 1 }}
                        title={label}
                        aria-label={label}
                      >
                        {clipped.end - clipped.start >= 90 ? rangeLabel(clipped) : ''}
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
            ))}

            <div className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3 border-t border-line/70 pt-2">
              <p className="text-xs font-medium text-accent">Open slots</p>
              <div className="grid h-8 overflow-hidden rounded bg-ink" style={{ gridTemplateColumns: columns }}>
                {Array.from({ length: slotCount }, (_, index) => (
                  <span
                    key={index}
                    aria-hidden="true"
                    className={`row-start-1 border-l ${index % 4 === 0 ? 'border-line/80' : 'border-line/30'}`}
                    style={{ gridColumn: `${index + 1}`, gridRow: 1 }}
                  />
                ))}
                {free.map((range) => (
                  <span
                    key={`${range.start}-${range.end}`}
                    className="z-10 my-1 min-w-0 overflow-hidden rounded border border-dashed border-accent/70 bg-accent/15"
                    style={{ gridColumn: slotColumns(range, start, slotCount), gridRow: 1 }}
                    title={`${rangeLabel(range)} available`}
                    aria-label={`${rangeLabel(range)} available`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 border-t border-line pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-sm font-medium text-text">Open booking times</h4>
          <p className="text-xs text-muted">{free.length} available {free.length === 1 ? 'period' : 'periods'}</p>
        </div>
        {free.length ? (
          <ul className="mt-2 flex flex-wrap gap-2">
            {free.map((range) => (
              <li key={`${range.start}-${range.end}`} className="rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-sm">
                <span className="font-mono text-text">{rangeLabel(range)}</span>
                <span className="ml-2 text-muted">{formatCompactDuration((range.end - range.start) * 60)} free</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">No open time in this day view.</p>
        )}
      </div>
    </section>
  );
}

export default function TodayEntries({
  day: requestedDay,
  entries,
  totalSeconds,
  selectedIds,
  generatingIds,
  timezone,
  roughNoteSuggestions,
  onToggleSelected,
  onToggleAllSelected,
  onUpdate,
  onGenerate,
  onDelete
}: TodayEntriesProps) {
  const day = requestedDay ?? (entries[0] ? dayInZone(entries[0].started_at, timezone) : todayInZone(timezone));
  const selectAllRef = useRef<HTMLInputElement>(null);
  const selectedCount = entries.filter((entry) => selectedIds.has(entry.id)).length;
  const allSelected = entries.length > 0 && selectedCount === entries.length;
  const groups = useMemo(() => buildGroups(entries, day, timezone), [day, entries, timezone]);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedCount > 0 && !allSelected;
    }
  }, [allSelected, selectedCount]);

  return (
    <section aria-labelledby="today-heading" className="space-y-3">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 id="today-heading" className="text-lg font-semibold text-text">Day view · {day}</h2>
          <p className="mt-1 text-sm text-muted">{entries.length} saved {entries.length === 1 ? 'entry' : 'entries'} · grouped by account number</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="min-h-10 rounded-md border border-line bg-elevated px-3 py-2 text-right">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Total today</p>
            <p className="font-mono text-sm font-semibold text-text">{formatCompactDuration(totalSeconds)}</p>
          </div>
          <label className="flex min-h-10 items-center gap-2 rounded-md border border-line px-3 py-2 text-sm text-muted">
            <input
              ref={selectAllRef}
              className="h-4 w-4 accent-accent"
              type="checkbox"
              checked={allSelected}
              disabled={entries.length === 0}
              onChange={(event) => onToggleAllSelected(event.target.checked)}
            />
            Select all
          </label>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line bg-surface p-6 text-sm text-muted">
          No completed entries for today. The schedule below shows open time from 08:00 to 18:00.
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => (
            <section key={group.key} className="rounded-lg border border-line bg-surface p-3 sm:p-4" aria-label={`${group.accountCode ?? 'Unassigned'} bookings`}>
              <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-line px-1 pb-3">
                <h3 className="font-mono text-sm font-semibold text-text">{group.accountCode ?? 'No account number'}</h3>
                {group.accountCode ? <ProjectBadge accountCode={group.accountCode} /> : null}
                <span className="min-w-0 truncate text-sm text-muted">{group.displayName}</span>
                <span className="ml-auto text-xs text-muted">{group.entries.length} {group.entries.length === 1 ? 'entry' : 'entries'} combined for this day</span>
              </div>
              <div className="space-y-2">
                {group.entries.map((entry) => (
                  <TimeEntryRow
                    key={entry.id}
                    entry={entry}
                    selected={selectedIds.has(entry.id)}
                    generating={generatingIds.has(entry.id)}
                    timezone={timezone}
                    roughNoteSuggestions={roughNoteSuggestions}
                    onToggleSelected={onToggleSelected}
                    onUpdate={onUpdate}
                    onGenerate={onGenerate}
                    onDelete={onDelete}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <DayTimeline groups={groups} />
    </section>
  );
}
