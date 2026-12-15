import type { TimeEntry } from '../lib/types';
import { formatCompactDuration } from '../lib/time';

interface ExportBarProps {
  selectedEntries: TimeEntry[];
  timezone?: string;
  isExporting: boolean;
  isDeleting: boolean;
  onExport: () => Promise<void>;
  onDeleteSelected: () => Promise<void>;
}

function exportItemCount(entries: TimeEntry[], timezone: string): number {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const groups = new Set<string>();
  for (const entry of entries) {
    if (!entry.project) {
      groups.add(`entry:${entry.id}`);
      continue;
    }
    const parts = formatter.formatToParts(new Date(entry.started_at));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    groups.add(`${entry.project.account_code}:${values.year}-${values.month}-${values.day}`);
  }
  return groups.size;
}

export default function ExportBar({
  selectedEntries,
  timezone = 'Europe/Zurich',
  isExporting,
  isDeleting,
  onExport,
  onDeleteSelected
}: ExportBarProps) {
  const totalSeconds = selectedEntries.reduce((sum, entry) => sum + entry.duration_seconds, 0);
  const missingTextCount = selectedEntries.filter((entry) => !entry.final_text.trim()).length;
  const calendarItemCount = exportItemCount(selectedEntries, timezone);
  const hasSelection = selectedEntries.length > 0;
  const exportDisabled = !hasSelection || isExporting || isDeleting || missingTextCount > 0;
  const deleteDisabled = !hasSelection || isExporting || isDeleting;

  return (
    <section
      className={`export-shell sticky bottom-4 z-20 rounded-lg border border-line bg-elevated/95 p-4 shadow-soft backdrop-blur ${
        isExporting ? 'is-exporting' : ''
      }`}
      aria-label="Export actions"
      aria-busy={isExporting}
    >
      {isExporting ? (
        <div className="export-animation" aria-hidden="true">
          <span className="export-spark export-spark-one" />
          <span className="export-spark export-spark-two" />
          <span className="export-spark export-spark-three" />
        </div>
      ) : null}
      <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-text">
            {selectedEntries.length} selected · {calendarItemCount} Outlook {calendarItemCount === 1 ? 'item' : 'items'} · {formatCompactDuration(totalSeconds)}
          </p>
          {isExporting ? (
            <p className="mt-1 text-xs text-accent">Preparing calendar file...</p>
          ) : missingTextCount > 0 ? (
            <p className="mt-1 text-xs text-danger">Add final booking text before export.</p>
          ) : (
            <p className="mt-1 text-xs text-muted">Same account and day entries combine into one event.</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          <button
            className="button button-danger"
            type="button"
            disabled={deleteDisabled}
            onClick={() => void onDeleteSelected()}
          >
            {isDeleting ? 'Deleting...' : 'Delete selected'}
          </button>
          <button
            className="button button-primary"
            type="button"
            disabled={exportDisabled}
            onClick={() => void onExport()}
          >
            <span className="inline-flex items-center gap-2">
              {isExporting ? (
                <span className="export-flight" aria-hidden="true">
                  <span className="export-flight-mark" />
                </span>
              ) : null}
              {isExporting ? 'Exporting...' : 'Export Outlook Calendar'}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
