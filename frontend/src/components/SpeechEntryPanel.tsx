import { useEffect, useRef, useState } from 'react';
import ProjectCombobox, { isValidProjectDisplayName } from './ProjectCombobox';
import RoughNotesInput from './RoughNotesInput';
import AudioVisualizer from './AudioVisualizer';
import type { ManualEntryPayload, SpeechEntryDraft } from '../lib/types';
import { parseSpeechEntries, transcribeAudio } from '../lib/api';
import { toDateTimeLocalValue, zonedLocalToUtcIso } from '../lib/time';

interface SpeechEntryPanelProps {
  timezone: string;
  isBusy: boolean;
  roughNoteSuggestions: string[];
  onCreateEntry: (payload: ManualEntryPayload) => Promise<boolean>;
}

interface EditableDraft {
  id: number;
  startedAt: string;
  endedAt: string;
  projectDisplayName: string;
  roughNotes: string;
}

const MAX_RECORDING_SECONDS = 180;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Something went wrong with speech entry.';
}

function draftFromResponse(draft: SpeechEntryDraft, id: number, timezone: string): EditableDraft {
  return {
    id,
    startedAt: draft.started_at ? toDateTimeLocalValue(draft.started_at, timezone) : '',
    endedAt: draft.ended_at ? toDateTimeLocalValue(draft.ended_at, timezone) : '',
    projectDisplayName: draft.project_display_name,
    roughNotes: draft.rough_notes
  };
}

export default function SpeechEntryPanel({ timezone, isBusy, roughNoteSuggestions, onCreateEntry }: SpeechEntryPanelProps) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [recordingStream, setRecordingStream] = useState<MediaStream | null>(null);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [language, setLanguage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<EditableDraft[]>([]);
  const [addingId, setAddingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasSpeechContent = Boolean(transcript || drafts.length || error);
  const isSpeechBusy = isStarting || isRecording || isTranscribing || isParsing || addingId !== null;

  useEffect(() => {
    if (isSpeechBusy || hasSpeechContent) setIsPanelOpen(true);
  }, [hasSpeechContent, isSpeechBusy]);

  useEffect(
    () => () => {
      if (stopTimerRef.current !== null) window.clearTimeout(stopTimerRef.current);
      if (elapsedTimerRef.current !== null) window.clearInterval(elapsedTimerRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    },
    []
  );

  async function startRecording() {
    setError(null);
    setTranscript('');
    setLanguage(null);
    setDrafts([]);
    setRecordingSeconds(0);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('This browser does not support microphone recording.');
      return;
    }

    try {
      setIsStarting(true);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setRecordingStream(stream);
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((candidate) =>
        MediaRecorder.isTypeSupported(candidate)
      );
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        if (stopTimerRef.current !== null) {
          window.clearTimeout(stopTimerRef.current);
          stopTimerRef.current = null;
        }
        if (elapsedTimerRef.current !== null) {
          window.clearInterval(elapsedTimerRef.current);
          elapsedTimerRef.current = null;
        }
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setRecordingStream(null);
        const audio = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        chunksRef.current = [];
        void transcribeRecording(audio);
      };
      recorder.start(1000);
      setIsStarting(false);
      setIsRecording(true);
      const recordingStartedAt = Date.now();
      elapsedTimerRef.current = window.setInterval(
        () => setRecordingSeconds(Math.floor((Date.now() - recordingStartedAt) / 1000)),
        1000
      );
      stopTimerRef.current = window.setTimeout(() => {
        setError('Recording stopped at the 3-minute limit. Transcribing the recording now.');
        if (recorder.state === 'recording') recorder.stop();
        setIsRecording(false);
      }, MAX_RECORDING_SECONDS * 1000);
    } catch (cause) {
      setIsStarting(false);
      setError(errorMessage(cause));
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setRecordingStream(null);
    }
  }

  function stopRecording() {
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder?.state === 'recording') recorder.stop();
    setIsRecording(false);
  }

  async function transcribeRecording(audio: Blob) {
    if (!audio.size) {
      setError('No audio was recorded. Please try again.');
      return;
    }
    setIsTranscribing(true);
    setError(null);
    try {
      const result = await transcribeAudio(audio);
      setTranscript(result.transcript);
      setLanguage(result.language);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setIsTranscribing(false);
    }
  }

  async function analyzeTranscript() {
    if (!transcript.trim()) return;
    setIsParsing(true);
    setError(null);
    try {
      const result = await parseSpeechEntries(transcript);
      setDrafts(result.entries.map((draft, index) => draftFromResponse(draft, Date.now() + index, timezone)));
      if (result.entries.length === 0) {
        setError('No entries found. Include a time range, account, and a short description of the work.');
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setIsParsing(false);
    }
  }

  function updateDraft(id: number, values: Partial<EditableDraft>) {
    setDrafts((current) => current.map((draft) => (draft.id === id ? { ...draft, ...values } : draft)));
  }

  async function addDraft(draft: EditableDraft) {
    if (!draft.startedAt || !draft.endedAt || !isValidProjectDisplayName(draft.projectDisplayName) || !draft.roughNotes.trim()) {
      return;
    }
    const startedAt = zonedLocalToUtcIso(draft.startedAt, timezone);
    const endedAt = zonedLocalToUtcIso(draft.endedAt, timezone);
    if (new Date(endedAt) <= new Date(startedAt)) {
      setError('End time must be after start time.');
      return;
    }

    setAddingId(draft.id);
    setError(null);
    try {
      const created = await onCreateEntry({
        project_display_name: draft.projectDisplayName.trim(),
        started_at: startedAt,
        ended_at: endedAt,
        rough_notes: draft.roughNotes.trim(),
        final_text: draft.roughNotes.trim()
      });
      if (created) setDrafts((current) => current.filter((item) => item.id !== draft.id));
    } finally {
      setAddingId(null);
    }
  }

  const formattedDuration = `${String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:${String(recordingSeconds % 60).padStart(2, '0')}`;

  return (
    <section className="panel overflow-hidden" aria-label="Speech to entries">
      <button
        className="flex min-h-14 w-full items-center justify-between gap-4 px-4 py-3 text-left transition hover:bg-elevated focus:outline-none focus:ring-2 focus:ring-accent/30"
        type="button"
        aria-expanded={isPanelOpen}
        aria-controls="speech-entry-content"
        disabled={isSpeechBusy}
        onClick={() => setIsPanelOpen((open) => !open)}
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium text-text">Voice entry</span>
          <span className="mt-0.5 block text-xs text-muted">Record and review a time entry by voice</span>
        </span>
        <span className="shrink-0 text-xs text-muted">
          {isRecording
            ? `Recording · ${formattedDuration}`
            : isTranscribing
              ? 'Transcribing…'
              : drafts.length
                ? `${drafts.length} ${drafts.length === 1 ? 'draft' : 'drafts'} to review`
                : transcript
                  ? 'Transcript ready'
                  : isPanelOpen
                    ? 'Close'
                    : 'Open'}
        </span>
      </button>

      {isPanelOpen ? <div id="speech-entry-content" className="border-t border-line p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold text-text">Speak your entries</h2>
          <p className="mt-1 text-sm text-muted">Record a note with times and accounts. Whisper transcribes locally; review entries before adding.</p>
          <p className="mt-1 text-xs text-muted">The first use may take a little longer while the local Whisper model loads.</p>
        </div>
        <button
          className={isRecording ? 'button button-danger' : 'button button-primary'}
          type="button"
          disabled={isStarting || (!isRecording && (isTranscribing || isParsing || isBusy || addingId !== null))}
          onClick={() => (isRecording ? stopRecording() : void startRecording())}
        >
          {isStarting ? 'Requesting microphone…' : isRecording ? `Stop recording · ${formattedDuration}` : 'Record entries'}
        </button>
      </div>

      <div className="mt-5 overflow-hidden rounded-xl border border-line bg-ink/80 px-4 pt-3">
        <div className="flex items-center justify-between gap-3 text-xs">
          <p className="flex items-center gap-2 text-muted" role="status" aria-live="polite">
            <span className={`h-2 w-2 rounded-full ${isRecording ? 'bg-danger motion-safe:animate-pulse' : 'bg-accent'}`} />
            {isStarting ? 'Connecting to microphone…' : isRecording ? 'Listening · speak clearly' : 'Audio input ready'}
          </p>
          <span className="font-mono tabular-nums text-text">{formattedDuration}</span>
        </div>
        <AudioVisualizer stream={recordingStream} active={isRecording} />
      </div>

      <p className="mt-2 text-xs text-muted">
        Unspecified times are treated as daytime work hours: “3 to 4” becomes 15:00–16:00.
      </p>

      {isTranscribing ? <p className="mt-4 text-sm text-muted" role="status">Transcribing with the local Whisper model…</p> : null}
      {language && transcript ? <p className="mt-3 text-xs text-muted">Detected language: {language}</p> : null}
      {error ? <p className="mt-3 text-sm text-danger" role="status">{error}</p> : null}

      {transcript || isTranscribing ? (
        <div className="mt-4 border-t border-line pt-4">
          <label className="label" htmlFor="speech-transcript">Transcript · edit if needed</label>
          <textarea
            id="speech-transcript"
            className="field mt-1 min-h-24 leading-6"
            value={transcript}
            rows={3}
            onChange={(event) => setTranscript(event.target.value)}
            disabled={isTranscribing || isParsing}
          />
          <button
            className="button mt-3"
            type="button"
            disabled={!transcript.trim() || isParsing || isTranscribing || isBusy}
            onClick={() => void analyzeTranscript()}
          >
            {isParsing ? 'Extracting entries…' : 'Extract entries'}
          </button>
        </div>
      ) : null}

      {drafts.length ? (
        <div className="mt-5 space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-text">Review before adding</h3>
            <p className="text-xs text-muted">Adding an entry also runs the existing booking-text improvement.</p>
          </div>
          {drafts.map((draft, index) => {
            const validProject = isValidProjectDisplayName(draft.projectDisplayName);
            const canAdd = Boolean(draft.startedAt && draft.endedAt && validProject && draft.roughNotes.trim());
            return (
              <article key={draft.id} className="rounded-lg border border-line bg-ink p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="text-sm font-medium text-text">Entry {index + 1}</h4>
                  <button
                    className="text-xs text-muted hover:text-danger"
                    type="button"
                    onClick={() => setDrafts((current) => current.filter((item) => item.id !== draft.id))}
                  >
                    Remove
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor={`speech-${draft.id}-start`}>Start</label>
                    <input
                      id={`speech-${draft.id}-start`}
                      className="field mt-1"
                      type="datetime-local"
                      step={900}
                      value={draft.startedAt}
                      onChange={(event) => updateDraft(draft.id, { startedAt: event.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor={`speech-${draft.id}-end`}>End</label>
                    <input
                      id={`speech-${draft.id}-end`}
                      className="field mt-1"
                      type="datetime-local"
                      step={900}
                      value={draft.endedAt}
                      onChange={(event) => updateDraft(draft.id, { endedAt: event.target.value })}
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <ProjectCombobox
                    value={draft.projectDisplayName}
                    onChange={(value) => updateDraft(draft.id, { projectDisplayName: value })}
                    inputId={`speech-${draft.id}-project`}
                  />
                </div>
                <div className="mt-3">
                  <RoughNotesInput
                    value={draft.roughNotes}
                    onChange={(value) => updateDraft(draft.id, { roughNotes: value })}
                    suggestions={roughNoteSuggestions}
                    inputId={`speech-${draft.id}-notes`}
                  />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  {!validProject ? (
                    <p className="text-xs text-muted">
                      {draft.projectDisplayName
                        ? 'Choose or correct the account before adding.'
                        : 'No account matched clearly. Select the correct account before adding.'}
                    </p>
                  ) : <span />}
                  <button
                    className="button button-primary"
                    type="button"
                    disabled={!canAdd || isBusy || addingId !== null}
                    onClick={() => void addDraft(draft)}
                  >
                    {addingId === draft.id ? 'Adding…' : 'Add entry'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
      </div> : null}
    </section>
  );
}
