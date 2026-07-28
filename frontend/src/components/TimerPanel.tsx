import { useEffect, useMemo, useRef, useState } from 'react';
import ProjectCombobox, { isValidProjectDisplayName } from './ProjectCombobox';
import ProjectBadge from './ProjectBadge';
import RoughNotesInput from './RoughNotesInput';
import type { ManualEntryPayload, TimeEntry } from '../lib/types';
import {
  elapsedSecondsSince,
  formatCompactDuration,
  formatDateTime,
  formatDuration,
  formatTime,
  localDateTimeValueForDayMinute,
  roundedBookingEnd,
  roundDateUpToSlot,
  timeSpanTagFromDescription,
  todayInZone,
  toDateTimeLocalValue,
  zonedLocalToUtcIso
} from '../lib/time';

interface TimerPanelProps {
  activeEntry: TimeEntry | null;
  timezone: string;
  isBusy: boolean;
  roughNoteSuggestions: string[];
  onStart: (projectDisplayName: string | null, roughNotes: string) => Promise<void>;
  onStop: (entryId: number, projectDisplayName: string, roughNotes: string) => Promise<void>;
  onDiscard: (entryId: number) => Promise<void>;
  onManualEntry: (payload: ManualEntryPayload) => Promise<void>;
}

function useTicker(enabled: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return now;
}

function defaultManualTimes(timezone: string): { start: string; end: string } {
  const end = roundDateUpToSlot(new Date());
  const start = new Date(end.getTime() - 60 * 60 * 1000);
  return {
    start: toDateTimeLocalValue(start.toISOString(), timezone),
    end: toDateTimeLocalValue(end.toISOString(), timezone)
  };
}

export default function TimerPanel({
  activeEntry,
  timezone,
  isBusy,
  roughNoteSuggestions,
  onStart,
  onStop,
  onDiscard,
  onManualEntry
}: TimerPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const projectRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const [project, setProject] = useState('');
  const [roughNotes, setRoughNotes] = useState('');
  const [showManual, setShowManual] = useState(false);
  const manualDefaults = useMemo(() => defaultManualTimes(timezone), [timezone]);
  const [manualStart, setManualStart] = useState(manualDefaults.start);
  const [manualEnd, setManualEnd] = useState(manualDefaults.end);
  const now = useTicker(Boolean(activeEntry));

  useEffect(() => {
    setManualStart(manualDefaults.start);
    setManualEnd(manualDefaults.end);
  }, [manualDefaults]);

  useEffect(() => {
    if (activeEntry) {
      setProject(activeEntry.project?.display_name ?? '');
      setRoughNotes(activeEntry.rough_notes);
    }
  }, [activeEntry?.id]);

  const canUseProject = isValidProjectDisplayName(project);
  const activeDuration = activeEntry ? elapsedSecondsSince(activeEntry.created_at, now) : 0;
  const currentBookingEndDate = activeEntry ? roundedBookingEnd(activeEntry.started_at, now) : null;
  const bookedDuration =
    activeEntry && currentBookingEndDate ? elapsedSecondsSince(activeEntry.started_at, currentBookingEndDate) : 0;
  const currentBookingEnd = currentBookingEndDate ? currentBookingEndDate.toISOString() : null;
  const roughNoteTimeSpan = useMemo(() => timeSpanTagFromDescription(roughNotes), [roughNotes]);

  useEffect(() => {
    if (activeEntry || !roughNoteTimeSpan) {
      return;
    }

    const today = todayInZone(timezone);
    setManualStart(localDateTimeValueForDayMinute(today, roughNoteTimeSpan.startMinutes));
    setManualEnd(localDateTimeValueForDayMinute(today, roughNoteTimeSpan.endMinutes));
    setShowManual(true);
  }, [activeEntry, roughNoteTimeSpan?.tag, roughNoteTimeSpan?.startMinutes, roughNoteTimeSpan?.endMinutes, timezone]);

  async function handleStart() {
    await onStart(project.trim() || null, roughNotes);
  }

  async function handleStop() {
    if (!activeEntry || !canUseProject) {
      return;
    }
    await onStop(activeEntry.id, project.trim(), roughNotes);
    setRoughNotes('');
  }

  async function handleManualEntry() {
    if (!canUseProject || !manualStart || !manualEnd) {
      return;
    }
    await onManualEntry({
      project_display_name: project.trim(),
      started_at: zonedLocalToUtcIso(manualStart, timezone),
      ended_at: zonedLocalToUtcIso(manualEnd, timezone),
      rough_notes: roughNotes,
      final_text: roughNotes.trim()
    });
    setRoughNotes('');
    setShowManual(false);
  }

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (event.repeat || isBusy) {
        return;
      }

      if (!event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }

      if (event.code === 'KeyQ') {
        event.preventDefault();
        projectRef.current?.focus();
        return;
      }

      if (event.code === 'KeyT') {
        event.preventDefault();
        if (activeEntry) {
          if (canUseProject) {
            void handleStop();
          }
        } else {
          void onStart(project.trim() || null, roughNotes);
        }
        return;
      }

      if (event.code === 'KeyS' && showManual) {
        event.preventDefault();
        if (canUseProject && manualStart && manualEnd) {
          void handleManualEntry();
        }
        return;
      }

      if (event.code === 'KeyM') {
        event.preventDefault();
        setShowManual((visible) => !visible);
        return;
      }
    }

    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [
    activeEntry,
    canUseProject,
    isBusy,
    manualEnd,
    manualStart,
    onManualEntry,
    onStart,
    onStop,
    project,
    roughNotes,
    showManual,
    timezone
  ]);

  if (activeEntry) {
    return (
      <section ref={panelRef} className="panel p-5 sm:p-6" aria-label="Active timer">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="label">Active timer</p>
            <div className="mt-2 font-mono text-5xl font-semibold leading-none text-text sm:text-6xl">
              {formatDuration(activeDuration)}
            </div>
            <div className="mt-4 space-y-1 text-sm text-muted">
              {activeEntry.project ? (
                <p className="flex flex-wrap items-center gap-2 text-text">
                  <span>{activeEntry.project.display_name}</span>
                  <ProjectBadge accountCode={activeEntry.project.account_code} />
                </p>
              ) : (
                <p className="text-muted">No project selected</p>
              )}
              <p>Started {formatDateTime(activeEntry.created_at, timezone)}</p>
              {currentBookingEnd ? (
                <p>
                  Booking block {formatTime(activeEntry.started_at, timezone)}-{formatTime(currentBookingEnd, timezone)} |{' '}
                  {formatCompactDuration(bookedDuration)}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              className="button button-primary"
              type="button"
              disabled={isBusy || !canUseProject}
              aria-keyshortcuts="Alt+T"
              onClick={handleStop}
            >
              Stop timer
            </button>
            <button
              className="button"
              type="button"
              disabled={isBusy}
              onClick={() => void onDiscard(activeEntry.id)}
            >
              Discard
            </button>
          </div>
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-[minmax(15rem,0.85fr)_minmax(20rem,1.15fr)] md:items-start">
          <ProjectCombobox
            value={project}
            onChange={setProject}
            onSelect={() => notesRef.current?.focus()}
            inputId="active-timer-project"
            inputRef={projectRef}
          />
          <RoughNotesInput
            value={roughNotes}
            onChange={setRoughNotes}
            inputRef={notesRef}
            suggestions={roughNoteSuggestions}
            placeholder="Notes for this entry."
          />
        </div>
      </section>
    );
  }

  return (
    <section ref={panelRef} className="panel p-5 sm:p-6" aria-label="New time entry">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_15rem] xl:items-start">
        <div className="grid gap-4 md:grid-cols-[minmax(15rem,0.85fr)_minmax(20rem,1.15fr)] md:items-start">
          <ProjectCombobox
            value={project}
            onChange={setProject}
            onSelect={() => notesRef.current?.focus()}
            inputId="timer-project"
            inputRef={projectRef}
          />
          <RoughNotesInput
            value={roughNotes}
            onChange={setRoughNotes}
            inputRef={notesRef}
            onSubmitShortcut={showManual ? handleManualEntry : undefined}
            suggestions={roughNoteSuggestions}
          />
        </div>
        <div className="flex flex-col gap-2 xl:pt-6">
          <button
            className="button button-primary w-full"
            type="button"
            disabled={isBusy}
              aria-keyshortcuts="Alt+T"
            onClick={handleStart}
          >
            Start timer
          </button>
          <button
            className="button w-full"
            type="button"
            onClick={() => setShowManual((visible) => !visible)}
          >
            Add completed entry
          </button>
        </div>
      </div>

      {showManual ? (
        <div className="mt-5 grid gap-4 border-t border-line pt-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="manual-start">
              Start time
            </label>
            <input
              id="manual-start"
              className="field mt-1"
              type="datetime-local"
              step={900}
              value={manualStart}
              onChange={(event) => setManualStart(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="manual-end">
              End time
            </label>
            <input
              id="manual-end"
              className="field mt-1"
              type="datetime-local"
              step={900}
              value={manualEnd}
              onChange={(event) => setManualEnd(event.target.value)}
            />
          </div>
          <button
            className="button button-primary"
            type="button"
            disabled={isBusy || !canUseProject || !manualStart || !manualEnd}
            aria-keyshortcuts="Alt+S"
            onClick={handleManualEntry}
          >
            Save entry
          </button>
        </div>
      ) : null}
    </section>
  );
}
