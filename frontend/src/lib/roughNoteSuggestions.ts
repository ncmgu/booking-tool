import type { TimeEntry } from './types';

const WORD_PATTERN = /[A-Za-z0-9][A-Za-z0-9+/#:._-]{2,}/g;

function addCandidate(candidates: Map<string, number>, value: string, weight = 1) {
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 4) {
    return;
  }
  candidates.set(cleaned, (candidates.get(cleaned) ?? 0) + weight);
}

export function buildRoughNoteSuggestions(entries: TimeEntry[]): string[] {
  const candidates = new Map<string, number>();

  for (const entry of entries) {
    const roughNotes = entry.rough_notes.trim();
    if (!roughNotes) {
      continue;
    }

    addCandidate(candidates, roughNotes, 2);

    for (const line of roughNotes.split(/\n+/)) {
      addCandidate(candidates, line, 2);
    }

    for (const match of roughNotes.matchAll(WORD_PATTERN)) {
      addCandidate(candidates, match[0]);
    }
  }

  return [...candidates.entries()]
    .sort(([leftValue, leftCount], [rightValue, rightCount]) => {
      if (rightCount !== leftCount) {
        return rightCount - leftCount;
      }
      if (leftValue.length !== rightValue.length) {
        return leftValue.length - rightValue.length;
      }
      return leftValue.localeCompare(rightValue);
    })
    .map(([value]) => value)
    .slice(0, 120);
}
