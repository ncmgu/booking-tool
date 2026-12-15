export interface Project {
  id: number;
  account_code: string;
  customer_name: string;
  display_name: string;
  is_archived: boolean;
  created_at: string;
  last_used_at: string;
}

export interface TimeEntry {
  id: number;
  project_id: number | null;
  project: Project | null;
  started_at: string;
  ended_at: string | null;
  rough_notes: string;
  generated_text: string | null;
  final_text: string;
  is_running: boolean;
  exported_at: string | null;
  created_at: string;
  updated_at: string;
  duration_seconds: number;
}

export interface OllamaStatus {
  available: boolean;
  model: string;
  model_exists: boolean;
  message: string;
}

export interface Health {
  status: string;
  timezone: string;
  system_instruction: string;
  system_instruction_is_custom: boolean;
}

export interface SystemInstruction {
  system_instruction: string;
  is_custom: boolean;
}

export interface SpeechTranscript {
  transcript: string;
  language: string | null;
}

export interface SpeechEntryDraft {
  started_at: string | null;
  ended_at: string | null;
  project_display_name: string;
  rough_notes: string;
}

export interface SpeechEntriesParseResponse {
  entries: SpeechEntryDraft[];
}

export interface ManualEntryPayload {
  project_display_name: string;
  started_at: string;
  ended_at: string;
  rough_notes: string;
  final_text?: string;
  confirm_overlap?: boolean;
}

export interface EntryUpdatePayload {
  project_display_name?: string;
  started_at?: string;
  ended_at?: string;
  rough_notes?: string;
  generated_text?: string;
  final_text?: string;
  confirm_overlap?: boolean;
}
