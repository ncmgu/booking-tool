import { describe, expect, it } from 'vitest';
import { buildRoughNoteSuggestions } from './roughNoteSuggestions';
import type { TimeEntry } from './types';

function makeEntry(id: number, roughNotes: string): TimeEntry {
  return {
    id,
    project_id: 1,
    project: {
      id: 1,
      account_code: 'DLZH123456',
      customer_name: 'Example Customer',
      display_name: 'DLZH123456 - Example Customer',
      is_archived: false,
      created_at: '2026-07-22T08:00:00Z',
      last_used_at: '2026-07-22T08:00:00Z'
    },
    started_at: '2026-07-22T08:00:00Z',
    ended_at: '2026-07-22T08:15:00Z',
    rough_notes: roughNotes,
    generated_text: null,
    final_text: roughNotes,
    is_running: false,
    exported_at: null,
    created_at: '2026-07-22T08:00:00Z',
    updated_at: '2026-07-22T08:00:00Z',
    duration_seconds: 900
  };
}

describe('buildRoughNoteSuggestions', () => {
  it('extracts reusable rough-note terms from history', () => {
    const suggestions = buildRoughNoteSuggestions([
      makeEntry(1, 'GPU-as-a-Service rollout'),
      makeEntry(2, 'debugged GPU-as-a-Service provisioning')
    ]);

    expect(suggestions).toContain('GPU-as-a-Service');
  });
});
