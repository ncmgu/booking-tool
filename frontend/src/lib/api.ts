import type {
  EntryUpdatePayload,
  Health,
  ManualEntryPayload,
  OllamaStatus,
  Project,
  SpeechEntriesParseResponse,
  SpeechTranscript,
  SystemInstruction,
  TimeEntry
} from './types';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

interface ApiErrorDetail {
  message?: string;
  code?: string;
}

function localDateStamp(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function fallbackExportFilename(): string {
  return `time-bookings-${localDateStamp()}.ics`;
}

function filenameFromContentDisposition(disposition: string): string | null {
  const encodedMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (encodedMatch?.[1]) {
    try {
      return decodeURIComponent(encodedMatch[1]);
    } catch {
      return encodedMatch[1];
    }
  }

  const quotedMatch = disposition.match(/filename="([^"]+)"/i);
  if (quotedMatch?.[1]) {
    return quotedMatch[1];
  }

  const plainMatch = disposition.match(/filename=([^;]+)/i);
  return plainMatch?.[1]?.trim() ?? null;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {})
    }
  });

  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}.`;
    let code: string | undefined;
    try {
      const body = (await response.json()) as { detail?: ApiErrorDetail | string };
      if (typeof body.detail === 'string') {
        message = body.detail;
      } else if (body.detail) {
        message = body.detail.message ?? message;
        code = body.detail.code;
      }
    } catch {
      // Keep the HTTP status message when the response is not JSON.
    }
    throw new ApiError(response.status, message, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

async function requestForm<T>(path: string, body: FormData): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, { method: 'POST', body });
  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}.`;
    let code: string | undefined;
    try {
      const responseBody = (await response.json()) as { detail?: ApiErrorDetail | string };
      if (typeof responseBody.detail === 'string') {
        message = responseBody.detail;
      } else if (responseBody.detail) {
        message = responseBody.detail.message ?? message;
        code = responseBody.detail.code;
      }
    } catch {
      // Keep the HTTP status message when the response is not JSON.
    }
    throw new ApiError(response.status, message, code);
  }
  return (await response.json()) as T;
}

export function transcribeAudio(audio: Blob): Promise<SpeechTranscript> {
  const suffix = audio.type.includes('mp4') ? 'm4a' : audio.type.includes('ogg') ? 'ogg' : 'webm';
  const form = new FormData();
  form.append('audio', audio, `speech.${suffix}`);
  return requestForm<SpeechTranscript>('/api/speech/transcribe', form);
}

export function parseSpeechEntries(transcript: string): Promise<SpeechEntriesParseResponse> {
  return request<SpeechEntriesParseResponse>('/api/speech/entries', {
    method: 'POST',
    body: JSON.stringify({ transcript })
  });
}

export function getHealth(): Promise<Health> {
  return request<Health>('/api/health');
}

export function getOllamaStatus(): Promise<OllamaStatus> {
  return request<OllamaStatus>('/api/ollama/status');
}

export function updateSystemInstruction(systemInstruction: string | null): Promise<SystemInstruction> {
  return request<SystemInstruction>('/api/settings/system-instruction', {
    method: 'PUT',
    body: JSON.stringify({ system_instruction: systemInstruction })
  });
}

export function getProjects(query: string): Promise<Project[]> {
  const params = query ? `?q=${encodeURIComponent(query)}` : '';
  return request<Project[]>(`/api/projects${params}`);
}

export function deleteProject(projectId: number): Promise<void> {
  return request<void>(`/api/projects/${projectId}`, { method: 'DELETE' });
}

export function getTimeEntries(dateFrom: string, dateTo: string): Promise<TimeEntry[]> {
  return request<TimeEntry[]>(`/api/time-entries?date_from=${dateFrom}&date_to=${dateTo}`);
}

export function getAllTimeEntries(): Promise<TimeEntry[]> {
  return request<TimeEntry[]>('/api/time-entries');
}

export function startTimer(projectDisplayName: string | null, roughNotes: string): Promise<TimeEntry> {
  const cleanedProject = projectDisplayName?.trim() || null;
  return request<TimeEntry>('/api/time-entries/start', {
    method: 'POST',
    body: JSON.stringify({
      project_display_name: cleanedProject,
      rough_notes: roughNotes
    })
  });
}

export function stopTimer(
  entryId: number,
  projectDisplayName: string,
  roughNotes: string,
  confirmOverlap = false
): Promise<TimeEntry> {
  return request<TimeEntry>(`/api/time-entries/${entryId}/stop`, {
    method: 'POST',
    body: JSON.stringify({
      project_display_name: projectDisplayName.trim(),
      rough_notes: roughNotes,
      confirm_overlap: confirmOverlap
    })
  });
}

export function discardTimer(entryId: number): Promise<void> {
  return request<void>(`/api/time-entries/${entryId}/discard`, { method: 'POST' });
}

export function createManualEntry(payload: ManualEntryPayload): Promise<TimeEntry> {
  return request<TimeEntry>('/api/time-entries/manual', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function updateEntry(entryId: number, payload: EntryUpdatePayload): Promise<TimeEntry> {
  return request<TimeEntry>(`/api/time-entries/${entryId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  });
}

export function deleteEntry(entryId: number): Promise<void> {
  return request<void>(`/api/time-entries/${entryId}`, { method: 'DELETE' });
}

export function generateText(entryId: number, systemInstruction?: string): Promise<TimeEntry> {
  const cleanedInstruction = systemInstruction?.trim();
  const init: RequestInit = {
    method: 'POST'
  };
  if (cleanedInstruction) {
    init.body = JSON.stringify({ system_instruction: systemInstruction });
  }
  return request<TimeEntry>(`/api/time-entries/${entryId}/generate-text`, {
    ...init
  });
}

export async function exportEntries(entryIds: number[]): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(`${API_BASE_URL}/api/time-entries/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entry_ids: entryIds })
  });

  if (!response.ok) {
    let message = `Export failed with HTTP ${response.status}.`;
    let code: string | undefined;
    try {
      const body = (await response.json()) as { detail?: ApiErrorDetail | string };
      if (typeof body.detail === 'string') {
        message = body.detail;
      } else if (body.detail) {
        message = body.detail.message ?? message;
        code = body.detail.code;
      }
    } catch {
      // Keep the HTTP status message when the response is not JSON.
    }
    throw new ApiError(response.status, message, code);
  }

  const disposition = response.headers.get('Content-Disposition') ?? '';
  return {
    blob: await response.blob(),
    filename: filenameFromContentDisposition(disposition) ?? fallbackExportFilename()
  };
}
