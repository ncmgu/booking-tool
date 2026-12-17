import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import TimeEntryRow from './TimeEntryRow';
import ProjectBadge from './ProjectBadge';
import type { EntryUpdatePayload, TimeEntry } from '../lib/types';
import { formatCompactDuration, localDateTimeValueForDayMinute, todayInZone, zonedLocalToUtcIso } from '../lib/time';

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

type TimelineMode = 'move' | 'resize-start' | 'resize-end';

interface TimelineGesture {
  entryId: number;
  pointerId: number;
  mode: TimelineMode;
  startX: number;
  laneWidth: number;
  axisMinutes: number;
  axisStart: number;
  axisEnd: number;
  originalStart: number;
  originalEnd: number;
  start: number;
  end: number;
}

interface TimelineEntry {
  entry: TimeEntry;
  accountCode: string | null;
  displayName: string;
  start: number;
  end: number;
}

function moveGestureTo(gesture: TimelineGesture, clientX: number): TimelineGesture {
  const delta = Math.round((((clientX - gesture.startX) / gesture.laneWidth) * gesture.axisMinutes) / SLOT_MINUTES) * SLOT_MINUTES;
  if (gesture.mode === 'move') {
    const duration = gesture.originalEnd - gesture.originalStart;
    const start = Math.max(gesture.axisStart, Math.min(gesture.axisEnd - duration, gesture.originalStart + delta));
    return { ...gesture, start, end: start + duration };
  }
  if (gesture.mode === 'resize-start') {
    const start = Math.max(gesture.axisStart, Math.min(gesture.originalEnd - SLOT_MINUTES, gesture.originalStart + delta));
    return { ...gesture, start, end: gesture.originalEnd };
  }
  const end = Math.max(gesture.originalStart + SLOT_MINUTES, Math.min(gesture.axisEnd, gesture.originalEnd + delta));
  return { ...gesture, start: gesture.originalStart, end };
}

function DayTimeline({
  groups,
  day,
  timezone,
  onUpdate
}: {
  groups: AccountGroup[];
  day: string;
  timezone: string;
  onUpdate: (entryId: number, payload: EntryUpdatePayload) => Promise<void>;
}) {
  const [gesture, setGesture] = useState<TimelineGesture | null>(null);
  const allRanges = groups.flatMap((group) => group.ranges);
  const earliest = allRanges.length ? Math.min(...allRanges.map((range) => range.start)) : DEFAULT_DAY_START;
  const latest = allRanges.length ? Math.max(...allRanges.map((range) => range.end)) : DEFAULT_DAY_END;
  const start = Math.max(0, Math.min(DEFAULT_DAY_START, Math.floor(earliest / 60) * 60 - 60));
  const end = Math.min(24 * 60, Math.max(DEFAULT_DAY_END, Math.ceil(latest / 60) * 60 + 60));
  const slotCount = Math.max(1, Math.ceil((end - start) / SLOT_MINUTES));
  const ticks = Array.from({ length: Math.floor((end - start) / 60) + 1 }, (_, index) => start + index * 60);
  const timelineEntries: TimelineEntry[] = groups.flatMap((group) =>
    group.entries.flatMap((entry) => {
      if (!entry.ended_at) return [];
      const entryStart = minuteOnDay(entry.started_at, day, timezone);
      const entryEnd = minuteOnDay(entry.ended_at, day, timezone, true);
      return entryEnd > entryStart
        ? [{ entry, accountCode: group.accountCode, displayName: group.displayName, start: entryStart, end: entryEnd }]
        : [];
    })
  );
  const displayedRanges = timelineEntries.map((item) =>
    gesture?.entryId === item.entry.id
      ? { start: gesture.start, end: gesture.end }
      : { start: item.start, end: item.end }
  );
  const free = openRanges(displayedRanges.length ? displayedRanges : allRanges, start, end);

  function beginGesture(
    event: ReactPointerEvent<HTMLDivElement | HTMLSpanElement>,
    item: TimelineEntry,
    mode: TimelineMode
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const block = event.currentTarget.closest<HTMLElement>('[data-entry-block]');
    const lane = block?.closest<HTMLElement>('[data-timeline-track]');
    const laneWidth = lane?.getBoundingClientRect().width ?? 0;
    if (!block || laneWidth <= 0) return;
    block.setPointerCapture(event.pointerId);
    setGesture({
      entryId: item.entry.id,
      pointerId: event.pointerId,
      mode,
      startX: event.clientX,
      laneWidth,
      axisMinutes: end - start,
      axisStart: start,
      axisEnd: end,
      originalStart: item.start,
      originalEnd: item.end,
      start: item.start,
      end: item.end
    });
  }

  function saveRange(entryId: number, rangeStart: number, rangeEnd: number) {
    if (rangeStart >= rangeEnd) return;
    void onUpdate(entryId, {
      started_at: zonedLocalToUtcIso(localDateTimeValueForDayMinute(day, rangeStart), timezone),
      ended_at: zonedLocalToUtcIso(localDateTimeValueForDayMinute(day, rangeEnd), timezone)
    }).catch(() => undefined);
  }

  function handleKeyMove(event: ReactKeyboardEvent<HTMLDivElement>, item: TimelineEntry) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? -SLOT_MINUTES : SLOT_MINUTES;
    if (event.shiftKey) {
      saveRange(item.entry.id, item.start, Math.max(item.start + SLOT_MINUTES, Math.min(end, item.end + delta)));
    } else {
      const duration = item.end - item.start;
      const nextStart = Math.max(start, Math.min(end - duration, item.start + delta));
      saveRange(item.entry.id, nextStart, nextStart + duration);
    }
  }

  const gridLines = Array.from({ length: slotCount + 1 }, (_, index) => (
    <span
      key={index}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-y-0 border-l ${index % 4 === 0 ? 'border-line/80' : 'border-line/30'}`}
      style={{ left: `${(index / slotCount) * 100}%` }}
    />
  ));

  return (
    <section className="rounded-lg border border-line bg-surface p-4 sm:p-5" aria-label="Day schedule">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-semibold text-text">Day schedule</h3>
          <p className="mt-1 text-sm text-muted">Drag a block to move it or either edge to resize it. Changes snap to 15 minutes.</p>
        </div>
        <p className="font-mono text-xs text-muted">{formatMinute(start)}–{formatMinute(end)}</p>
      </div>

      <div className="mt-5 overflow-x-auto pb-2">
        <div className="min-w-[42rem]">
          <div className="grid grid-cols-[9rem_minmax(0,1fr)] items-end gap-3">
            <span className="label">Account · duration</span>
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
            {timelineEntries.map((item) => {
              const preview = gesture?.entryId === item.entry.id ? gesture : null;
              const blockStart = preview?.start ?? item.start;
              const blockEnd = preview?.end ?? item.end;
              const visibleStart = Math.max(start, blockStart);
              const visibleEnd = Math.min(end, blockEnd);
              const duration = Math.max(0, blockEnd - blockStart);
              const durationLabel = formatCompactDuration(duration * 60);
              const label = `${rangeLabel({ start: blockStart, end: blockEnd })} · ${durationLabel} · ${item.accountCode ?? item.displayName}`;
              const left = ((visibleStart - start) / (end - start)) * 100;
              const width = ((visibleEnd - visibleStart) / (end - start)) * 100;
              return (
                <div key={item.entry.id} className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-medium text-text" title={item.accountCode ?? item.displayName}>
                      {item.accountCode ?? 'Unassigned'}
                    </p>
                    <p className="truncate text-[11px] text-muted" title={`${item.displayName} · ${durationLabel}`}>
                      {durationLabel} · {item.displayName}
                    </p>
                  </div>
                  <div data-timeline-track="true" className="relative h-9 rounded bg-ink">
                    {gridLines}
                    {visibleEnd > visibleStart ? (
                      <div
                        data-entry-block="true"
                        role="group"
                        tabIndex={0}
                        aria-label={`${item.displayName}, ${rangeLabel({ start: blockStart, end: blockEnd })}, ${durationLabel}. Drag to move; use arrow keys to adjust in 15-minute increments.`}
                        title={`${label} · drag to move · drag either edge to resize`}
                        className={`group absolute top-1 z-10 h-7 min-w-0 rounded border border-accent bg-accent/75 text-center text-[10px] leading-6 text-ink outline-none hover:bg-accent focus:ring-2 focus:ring-accent/50 ${preview ? 'cursor-grabbing' : 'cursor-grab'}`}
                        style={{ left: `${left}%`, width: `${width}%`, touchAction: 'none', userSelect: 'none' }}
                        onPointerDown={(event) => beginGesture(event, item, 'move')}
                        onPointerMove={(event) => {
                          if (gesture?.entryId === item.entry.id && gesture.pointerId === event.pointerId) {
                            setGesture(moveGestureTo(gesture, event.clientX));
                          }
                        }}
                        onPointerUp={(event) => {
                          if (gesture?.entryId !== item.entry.id || gesture.pointerId !== event.pointerId) return;
                          const finalGesture = moveGestureTo(gesture, event.clientX);
                          setGesture(null);
                          if (finalGesture.start !== item.start || finalGesture.end !== item.end) {
                            saveRange(item.entry.id, finalGesture.start, finalGesture.end);
                          }
                        }}
                        onPointerCancel={() => setGesture(null)}
                        onKeyDown={(event) => handleKeyMove(event, item)}
                      >
                        {duration >= 45 ? rangeLabel({ start: blockStart, end: blockEnd }) : ''}
                        <span
                          aria-hidden="true"
                          title="Resize start time"
                          className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize rounded-l bg-accent opacity-0 group-hover:opacity-100 group-focus:opacity-100"
                          onPointerDown={(event) => beginGesture(event, item, 'resize-start')}
                        />
                        <span
                          aria-hidden="true"
                          title="Resize end time"
                          className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize rounded-r bg-accent opacity-0 group-hover:opacity-100 group-focus:opacity-100"
                          onPointerDown={(event) => beginGesture(event, item, 'resize-end')}
                        />
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}

            <div className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3 border-t border-line/70 pt-2">
              <p className="text-xs font-medium text-accent">Open slots</p>
              <div className="relative h-8 overflow-hidden rounded bg-ink">
                {gridLines}
                {free.map((range) => {
                  const left = ((range.start - start) / (end - start)) * 100;
                  const width = ((range.end - range.start) / (end - start)) * 100;
                  return (
                    <span
                      key={`${range.start}-${range.end}`}
                      className="absolute inset-y-1 z-10 rounded border border-dashed border-accent/70 bg-accent/15"
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`${rangeLabel(range)} available`}
                      aria-label={`${rangeLabel(range)} available`}
                    />
                  );
                })}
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

      <DayTimeline groups={groups} day={day} timezone={timezone} onUpdate={onUpdate} />
    </section>
  );
}
