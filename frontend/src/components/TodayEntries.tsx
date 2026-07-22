import TimeEntryRow from './TimeEntryRow';
import type { EntryUpdatePayload, TimeEntry } from '../lib/types';
import { useEffect, useRef } from 'react';
import { formatCompactDuration } from '../lib/time';

interface TodayEntriesProps {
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

export default function TodayEntries({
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
  const selectAllRef = useRef<HTMLInputElement>(null);
  const selectedCount = entries.filter((entry) => selectedIds.has(entry.id)).length;
  const allSelected = entries.length > 0 && selectedCount === entries.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedCount > 0 && !allSelected;
    }
  }, [allSelected, selectedCount]);

  return (
    <section aria-labelledby="today-heading" className="space-y-3">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 id="today-heading" className="text-lg font-semibold text-text">
            Today's entries
          </h2>
          <p className="mt-1 text-sm text-muted">{entries.length} saved entries</p>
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
          No completed entries for today.
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => (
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
      )}
    </section>
  );
}
