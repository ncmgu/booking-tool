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
  project_id: number;
  project: Project;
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
