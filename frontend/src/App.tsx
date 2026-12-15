import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import ExportBar from './components/ExportBar';
import KeyboardShortcuts from './components/KeyboardShortcuts';
import OllamaStatus from './components/OllamaStatus';
import SystemPromptPanel from './components/SystemPromptPanel';
import SpeechEntryPanel from './components/SpeechEntryPanel';
import TimerPanel from './components/TimerPanel';
import TodayEntries from './components/TodayEntries';
import {
  ApiError,
  createManualEntry,
  deleteEntry,
  discardTimer,
  exportEntries,
  getAllTimeEntries,
  generateText,
  getHealth,
  getTimeEntries,
  startTimer,
  stopTimer,
  updateSystemInstruction,
  updateEntry
} from './lib/api';
import type { EntryUpdatePayload, ManualEntryPayload } from './lib/types';
import { waitForIcsDownloadAnimation } from './lib/exportAnimation';
import { buildRoughNoteSuggestions } from './lib/roughNoteSuggestions';
import { elapsedSecondsSince, roundDurationUpToSlot, subtractDescriptionBreaks, todayInZone } from './lib/time';

const DEFAULT_TIMEZONE = 'Europe/Zurich';
const SYSTEM_INSTRUCTION_STORAGE_KEY = 'booking-tool.systemInstruction';

function readStoredSystemInstruction(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    return window.localStorage.getItem(SYSTEM_INSTRUCTION_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeStoredSystemInstruction(value: string) {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (value.trim()) {
      window.localStorage.setItem(SYSTEM_INSTRUCTION_STORAGE_KEY, value);
    } else {
      window.localStorage.removeItem(SYSTEM_INSTRUCTION_STORAGE_KEY);
    }
  } catch {
    // The prompt still works for the current page when storage is unavailable.
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Something went wrong.';
}

function shouldConfirmOverlap(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'OVERLAP';
}

function downloadCalendar(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}

export default function App() {
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [generatingIds, setGeneratingIds] = useState<Set<number>>(() => new Set());
  const [isBusy, setIsBusy] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDeletingSelected, setIsDeletingSelected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [systemInstruction, setSystemInstruction] = useState(readStoredSystemInstruction);
  const [savedSystemInstruction, setSavedSystemInstruction] = useState('');
  const [systemInstructionIsCustom, setSystemInstructionIsCustom] = useState(false);
  const [isSavingSystemInstruction, setIsSavingSystemInstruction] = useState(false);
  const [systemInstructionSaveError, setSystemInstructionSaveError] = useState<string | null>(null);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: getHealth,
    staleTime: 60_000
  });
  const timezone = healthQuery.data?.timezone ?? DEFAULT_TIMEZONE;
  const hasSystemInstructionChanges = systemInstruction.trim() !== savedSystemInstruction.trim();
  const today = todayInZone(timezone);

  const entriesQuery = useQuery({
    queryKey: ['time-entries', today, timezone],
    queryFn: () => getTimeEntries(today, today),
    refetchInterval: 20_000
  });

  const historyQuery = useQuery({
    queryKey: ['time-entry-history'],
    queryFn: getAllTimeEntries,
    staleTime: 60_000
  });

  const entries = entriesQuery.data ?? [];
  const activeEntry = entries.find((entry) => entry.is_running) ?? null;
  const completedEntries = useMemo(() => entries.filter((entry) => !entry.is_running), [entries]);
  const totalTodaySeconds = useMemo(
    () =>
      entries.reduce((sum, entry) => {
        if (entry.is_running) {
          const runningSeconds = roundDurationUpToSlot(elapsedSecondsSince(entry.started_at, now));
          return sum + subtractDescriptionBreaks(runningSeconds, entry.rough_notes);
        }
        return sum + subtractDescriptionBreaks(entry.duration_seconds, `${entry.final_text}\n${entry.rough_notes}`);
      }, 0),
    [entries, now]
  );
  const selectedEntries = useMemo(
    () => completedEntries.filter((entry) => selectedIds.has(entry.id)),
    [completedEntries, selectedIds]
  );
  const roughNoteSuggestions = useMemo(() => {
    const byId = new Map<number, (typeof entries)[number]>();
    for (const entry of historyQuery.data ?? []) {
      byId.set(entry.id, entry);
    }
    for (const entry of entries) {
      byId.set(entry.id, entry);
    }
    return buildRoughNoteSuggestions([...byId.values()]);
  }, [entries, historyQuery.data]);

  useEffect(() => {
    const availableIds = new Set(completedEntries.map((entry) => entry.id));
    setSelectedIds((current) => new Set([...current].filter((entryId) => availableIds.has(entryId))));
  }, [completedEntries]);

  useEffect(() => {
    if (!activeEntry) {
      setNow(new Date());
      return undefined;
    }

    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [activeEntry?.id]);

  useEffect(() => {
    if (!healthQuery.data) {
      return;
    }
    setSavedSystemInstruction(healthQuery.data.system_instruction);
    setSystemInstructionIsCustom(healthQuery.data.system_instruction_is_custom);
    setSystemInstruction((current) => current || healthQuery.data.system_instruction);
  }, [healthQuery.data]);

  async function refreshEntries() {
    await queryClient.invalidateQueries({ queryKey: ['time-entries'] });
    await queryClient.invalidateQueries({ queryKey: ['projects'] });
  }

  async function runWithOverlapConfirmation<T>(operation: (confirmOverlap: boolean) => Promise<T>): Promise<T> {
    try {
      return await operation(false);
    } catch (error) {
      if (shouldConfirmOverlap(error) && window.confirm('This entry overlaps another entry. Save it anyway?')) {
        return operation(true);
      }
      throw error;
    }
  }

  async function handleStart(projectDisplayName: string | null, roughNotes: string) {
    setIsBusy(true);
    setNotice(null);
    try {
      await startTimer(projectDisplayName, roughNotes);
      await refreshEntries();
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setIsBusy(false);
    }
  }

  async function generateForEntry(entryId: number, roughNotes?: string) {
    if (roughNotes !== undefined && !roughNotes.trim()) {
      return;
    }
    setGeneratingIds((current) => new Set(current).add(entryId));
    try {
      await generateText(entryId, hasSystemInstructionChanges ? systemInstruction : undefined);
    } catch (error) {
      setNotice(`Text suggestion skipped: ${errorMessage(error)}`);
    } finally {
      setGeneratingIds((current) => {
        const next = new Set(current);
        next.delete(entryId);
        return next;
      });
      await refreshEntries();
    }
  }

  async function handleStop(entryId: number, projectDisplayName: string, roughNotes: string) {
    setIsBusy(true);
    setNotice(null);
    try {
      const stopped = await runWithOverlapConfirmation((confirmOverlap) =>
        stopTimer(entryId, projectDisplayName, roughNotes, confirmOverlap)
      );
      await refreshEntries();
      void generateForEntry(stopped.id, stopped.rough_notes);
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDiscard(entryId: number) {
    setIsBusy(true);
    setNotice(null);
    try {
      await discardTimer(entryId);
      await refreshEntries();
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setIsBusy(false);
    }
  }

  async function handleManualEntry(payload: ManualEntryPayload) {
    setIsBusy(true);
    setNotice(null);
    try {
      const created = await runWithOverlapConfirmation((confirmOverlap) =>
        createManualEntry({ ...payload, confirm_overlap: confirmOverlap })
      );
      await refreshEntries();
      void generateForEntry(created.id, created.rough_notes);
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSpeechEntry(payload: ManualEntryPayload): Promise<boolean> {
    setIsBusy(true);
    setNotice(null);
    try {
      const created = await runWithOverlapConfirmation((confirmOverlap) =>
        createManualEntry({ ...payload, confirm_overlap: confirmOverlap })
      );
      await refreshEntries();
      void generateForEntry(created.id, created.rough_notes);
      return true;
    } catch (error) {
      setNotice(errorMessage(error));
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  async function handleUpdate(entryId: number, payload: EntryUpdatePayload) {
    setNotice(null);
    try {
      await runWithOverlapConfirmation((confirmOverlap) => updateEntry(entryId, { ...payload, confirm_overlap: confirmOverlap }));
      await refreshEntries();
    } catch (error) {
      setNotice(errorMessage(error));
      throw error;
    }
  }

  async function handleGenerate(entryId: number) {
    setNotice(null);
    await generateForEntry(entryId);
  }

  async function handleDelete(entryId: number) {
    setNotice(null);
    try {
      await deleteEntry(entryId);
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(entryId);
        return next;
      });
      await refreshEntries();
    } catch (error) {
      setNotice(errorMessage(error));
    }
  }

  async function handleDeleteSelected() {
    const entryCount = selectedEntries.length;
    if (entryCount === 0) {
      return;
    }
    const label = entryCount === 1 ? 'this selected entry' : `these ${entryCount} selected entries`;
    if (!window.confirm(`Delete ${label}?`)) {
      return;
    }

    setIsDeletingSelected(true);
    setNotice(null);
    try {
      await Promise.all(selectedEntries.map((entry) => deleteEntry(entry.id)));
      setSelectedIds(new Set());
      await refreshEntries();
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setIsDeletingSelected(false);
    }
  }

  async function handleExport() {
    setIsExporting(true);
    setNotice(null);
    try {
      const { blob, filename } = await exportEntries([...selectedIds]);
      await waitForIcsDownloadAnimation();
      downloadCalendar(blob, filename);
      setSelectedIds(new Set());
      await refreshEntries();
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setIsExporting(false);
    }
  }

  function toggleSelected(entryId: number) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(entryId)) {
        next.delete(entryId);
      } else {
        next.add(entryId);
      }
      return next;
    });
  }

  function setAllSelected(selected: boolean) {
    setSelectedIds(selected ? new Set(completedEntries.map((entry) => entry.id)) : new Set());
  }

  function handleSystemInstructionChange(value: string) {
    setSystemInstruction(value);
    setSystemInstructionSaveError(null);
    writeStoredSystemInstruction(value);
  }

  async function handleSystemInstructionSave(): Promise<boolean> {
    setIsSavingSystemInstruction(true);
    setSystemInstructionSaveError(null);
    try {
      const saved = await updateSystemInstruction(systemInstruction);
      setSystemInstruction(saved.system_instruction);
      setSavedSystemInstruction(saved.system_instruction);
      setSystemInstructionIsCustom(saved.is_custom);
      writeStoredSystemInstruction('');
      void queryClient.invalidateQueries({ queryKey: ['health'] });
      return true;
    } catch (error) {
      setSystemInstructionSaveError(errorMessage(error));
      return false;
    } finally {
      setIsSavingSystemInstruction(false);
    }
  }

  async function handleSystemInstructionReset() {
    setIsSavingSystemInstruction(true);
    setSystemInstructionSaveError(null);
    try {
      const saved = await updateSystemInstruction(null);
      setSystemInstruction(saved.system_instruction);
      setSavedSystemInstruction(saved.system_instruction);
      setSystemInstructionIsCustom(saved.is_custom);
      void queryClient.invalidateQueries({ queryKey: ['health'] });
    } catch (error) {
      setSystemInstructionSaveError(errorMessage(error));
    } finally {
      setIsSavingSystemInstruction(false);
    }
    writeStoredSystemInstruction('');
  }

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (event.repeat) {
        return;
      }
      if (!event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }

      if (event.code === 'KeyA') {
        event.preventDefault();
        const allSelected = completedEntries.length > 0 && selectedIds.size === completedEntries.length;
        setAllSelected(!allSelected);
      }
      if (event.code === 'KeyE' && selectedEntries.length > 0 && !isExporting && !isDeletingSelected) {
        const canExport = selectedEntries.every((entry) => entry.final_text.trim());
        if (canExport) {
          event.preventDefault();
          void handleExport();
        }
      }
      if (event.code === 'KeyD' && selectedEntries.length > 0 && !isExporting && !isDeletingSelected) {
        event.preventDefault();
        void handleDeleteSelected();
      }
    }

    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [completedEntries, isDeletingSelected, isExporting, selectedEntries, selectedIds]);

  return (
    <main className="min-h-screen bg-ink px-4 py-6 text-text sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-normal text-text">Booking Tool</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <KeyboardShortcuts />
            <SystemPromptPanel
              value={systemInstruction}
              hasChanges={hasSystemInstructionChanges}
              isCustom={systemInstructionIsCustom}
              isSaving={isSavingSystemInstruction}
              saveError={systemInstructionSaveError}
              onChange={handleSystemInstructionChange}
              onSave={handleSystemInstructionSave}
              onReset={handleSystemInstructionReset}
            />
            <OllamaStatus />
          </div>
        </header>

        {notice ? (
          <div className="rounded-md border border-line bg-elevated px-4 py-3 text-sm text-muted" role="status">
            {notice}
          </div>
        ) : null}

        <TimerPanel
          activeEntry={activeEntry}
          timezone={timezone}
          isBusy={isBusy}
          roughNoteSuggestions={roughNoteSuggestions}
          onStart={handleStart}
          onStop={handleStop}
          onDiscard={handleDiscard}
          onManualEntry={handleManualEntry}
        />

        <SpeechEntryPanel
          timezone={timezone}
          isBusy={isBusy}
          roughNoteSuggestions={roughNoteSuggestions}
          onCreateEntry={handleSpeechEntry}
        />

        {entriesQuery.isLoading ? (
          <div className="rounded-lg border border-line bg-surface p-6 text-sm text-muted">Loading entries...</div>
        ) : (
          <TodayEntries
            day={today}
            entries={completedEntries}
            totalSeconds={totalTodaySeconds}
            selectedIds={selectedIds}
            generatingIds={generatingIds}
            timezone={timezone}
            roughNoteSuggestions={roughNoteSuggestions}
            onToggleSelected={toggleSelected}
            onToggleAllSelected={setAllSelected}
            onUpdate={handleUpdate}
            onGenerate={handleGenerate}
            onDelete={handleDelete}
          />
        )}

        <ExportBar
          selectedEntries={selectedEntries}
          timezone={timezone}
          isExporting={isExporting}
          isDeleting={isDeletingSelected}
          onExport={handleExport}
          onDeleteSelected={handleDeleteSelected}
        />
      </div>
    </main>
  );
}
