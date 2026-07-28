import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import ProjectCombobox from './ProjectCombobox';
import RoughNotesInput from './RoughNotesInput';
import ProjectBadge from './ProjectBadge';
import type { EntryUpdatePayload, TimeEntry } from '../lib/types';
import {
  formatCompactDuration,
  formatTime,
  toDateTimeLocalValue,
  zonedLocalToUtcIso
} from '../lib/time';

interface TimeEntryRowProps {
  entry: TimeEntry;
  selected: boolean;
  generating: boolean;
  timezone: string;
  roughNoteSuggestions: string[];
  onToggleSelected: (entryId: number) => void;
  onUpdate: (entryId: number, payload: EntryUpdatePayload) => Promise<void>;
  onGenerate: (entryId: number) => Promise<void>;
  onDelete: (entryId: number) => Promise<void>;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest('a, button, input, label, select, textarea, [role="button"]'))
  );
}

export default function TimeEntryRow({
  entry,
  selected,
  generating,
  timezone,
  roughNoteSuggestions,
  onToggleSelected,
  onUpdate,
  onGenerate,
  onDelete
}: TimeEntryRowProps) {
  const [expanded, setExpanded] = useState(false);
  const [startValue, setStartValue] = useState(() => toDateTimeLocalValue(entry.started_at, timezone));
  const [endValue, setEndValue] = useState(() =>
    entry.ended_at ? toDateTimeLocalValue(entry.ended_at, timezone) : ''
  );
  const [project, setProject] = useState(entry.project?.display_name ?? '');
  const [roughNotes, setRoughNotes] = useState(entry.rough_notes);
  const [finalText, setFinalText] = useState(entry.final_text);
  const finalTextRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setStartValue(toDateTimeLocalValue(entry.started_at, timezone));
    setEndValue(entry.ended_at ? toDateTimeLocalValue(entry.ended_at, timezone) : '');
    setProject(entry.project?.display_name ?? '');
    setRoughNotes(entry.rough_notes);
    setFinalText(entry.final_text);
  }, [entry, timezone]);

  function buildUpdatePayload(includeFinalText: boolean): EntryUpdatePayload {
    const payload: EntryUpdatePayload = {
      project_display_name: project,
      started_at: zonedLocalToUtcIso(startValue, timezone),
      rough_notes: roughNotes
    };
    if (endValue) {
      payload.ended_at = zonedLocalToUtcIso(endValue, timezone);
    }
    if (includeFinalText) {
      payload.final_text = finalText;
    }
    return payload;
  }

  async function handleSave() {
    try {
      await onUpdate(entry.id, buildUpdatePayload(true));
      setExpanded(false);
    } catch {
      // App-level error handling shows the notice.
    }
  }

  async function handleRegenerate() {
    try {
      await onUpdate(entry.id, buildUpdatePayload(false));
      await onGenerate(entry.id);
    } catch {
      // App-level error handling shows the notice.
    }
  }

  async function handleDelete() {
    if (window.confirm('Delete this entry?')) {
      await onDelete(entry.id);
    }
  }

  function handleRowKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!expanded || !event.altKey || event.ctrlKey || event.metaKey || event.code !== 'KeyS') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void handleSave();
  }

  function handleSummaryClick(event: MouseEvent<HTMLElement>) {
    if (!entry.is_running && !isInteractiveTarget(event.target)) {
      onToggleSelected(entry.id);
    }
  }

  const duration = entry.ended_at ? entry.duration_seconds : 0;
  const projectDisplayName = entry.project?.display_name ?? 'No project selected';
  const timeLabel = entry.ended_at
    ? `${formatTime(entry.started_at, timezone)}-${formatTime(entry.ended_at, timezone)}`
    : `${formatTime(entry.started_at, timezone)}-running`;

  return (
    <article
      className={`rounded-lg border bg-surface p-4 transition ${
        selected ? 'border-accent/70 shadow-soft' : 'border-line'
      }`}
      onKeyDown={handleRowKeyDown}
    >
      <div
        className="grid cursor-pointer gap-3 sm:grid-cols-[auto_11rem_1fr_auto] sm:items-start"
        onClick={handleSummaryClick}
      >
        <label className="flex items-center gap-2 pt-1 text-sm text-muted">
          <input
            className="h-4 w-4 accent-accent"
            type="checkbox"
            checked={selected}
            disabled={entry.is_running}
            onChange={() => onToggleSelected(entry.id)}
            aria-label={`Select ${projectDisplayName}`}
          />
        </label>
        <div className="text-sm">
          <p className="font-mono text-text">{timeLabel}</p>
          <p className="mt-1 text-muted">{formatCompactDuration(duration)}</p>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-medium text-text">{projectDisplayName}</p>
            {entry.project ? <ProjectBadge accountCode={entry.project.account_code} /> : null}
            {entry.exported_at ? (
              <span className="rounded border border-line px-2 py-0.5 text-xs text-muted">exported</span>
            ) : (
              <span className="rounded border border-accent/40 px-2 py-0.5 text-xs text-accent">not exported</span>
            )}
            {generating ? <span className="text-xs text-muted">improving text...</span> : null}
          </div>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted">
            {entry.final_text || entry.rough_notes || 'No booking text yet.'}
          </p>
        </div>
        <button className="button h-10" type="button" onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Close' : 'Edit'}
        </button>
      </div>

      {expanded ? (
        <div className="mt-4 grid gap-4 border-t border-line pt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <label className="label" htmlFor={`entry-${entry.id}-start`}>
                Start time
              </label>
              <input
                id={`entry-${entry.id}-start`}
                className="field mt-1"
                type="datetime-local"
                step={900}
                value={startValue}
                onChange={(event) => setStartValue(event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor={`entry-${entry.id}-end`}>
                End time
              </label>
              <input
                id={`entry-${entry.id}-end`}
                className="field mt-1"
                type="datetime-local"
                step={900}
                value={endValue}
                onChange={(event) => setEndValue(event.target.value)}
              />
            </div>
          </div>
          <ProjectCombobox
            value={project}
            onChange={setProject}
            onSelect={() => finalTextRef.current?.focus()}
            inputId={`entry-${entry.id}-project`}
          />
          <RoughNotesInput
            value={roughNotes}
            onChange={setRoughNotes}
            suggestions={roughNoteSuggestions}
            inputId={`entry-${entry.id}-rough`}
          />
          <div>
            <label className="label" htmlFor={`entry-${entry.id}-final`}>
              Final booking text
            </label>
            <textarea
              id={`entry-${entry.id}-final`}
              ref={finalTextRef}
              className="field mt-1 min-h-20 resize-y leading-6"
              value={finalText}
              rows={3}
              onChange={(event) => setFinalText(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="button button-primary" type="button" aria-keyshortcuts="Alt+S" onClick={handleSave}>
              Save changes
            </button>
            <button className="button" type="button" disabled={generating} onClick={() => void handleRegenerate()}>
              Regenerate text
            </button>
            <button className="button button-danger ml-auto" type="button" onClick={handleDelete}>
              Delete
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
