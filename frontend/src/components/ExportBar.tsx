import type { TimeEntry } from '../lib/types';
import { formatCompactDuration } from '../lib/time';

interface ExportBarProps {
  selectedEntries: TimeEntry[];
  isExporting: boolean;
  isDeleting: boolean;
  onExport: () => Promise<void>;
  onDeleteSelected: () => Promise<void>;
}

export default function ExportBar({
  selectedEntries,
  isExporting,
  isDeleting,
  onExport,
  onDeleteSelected
}: ExportBarProps) {
  const totalSeconds = selectedEntries.reduce((sum, entry) => sum + entry.duration_seconds, 0);
  const missingTextCount = selectedEntries.filter((entry) => !entry.final_text.trim()).length;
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
            {selectedEntries.length} selected · {formatCompactDuration(totalSeconds)}
          </p>
          {isExporting ? (
            <p className="mt-1 text-xs text-accent">Preparing calendar file...</p>
          ) : missingTextCount > 0 ? (
            <p className="mt-1 text-xs text-danger">Add final booking text before export.</p>
          ) : (
            <p className="mt-1 text-xs text-muted">Ready for Outlook export.</p>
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
