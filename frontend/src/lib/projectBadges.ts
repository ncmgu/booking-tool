export type ProjectBadgeTone = 'support' | 'presales' | 'internal';

export interface ProjectBadgeDetails {
  label: string;
  tone: ProjectBadgeTone;
}

export function accountCodeFromDisplayName(value: string): string {
  return value.trim().split(/\s+-\s+/, 1)[0]?.trim().toUpperCase() ?? '';
}

export function projectBadgeDetails(accountCode: string): ProjectBadgeDetails | null {
  const normalized = accountCode.trim().toUpperCase();
  if (normalized.startsWith('DLSE')) {
    return { label: 'Support', tone: 'support' };
  }
  if (normalized.startsWith('DLPS')) {
    return { label: 'Presales', tone: 'presales' };
  }
  if (/^DL\d{2}(?:-|$|\d)/.test(normalized)) {
    return { label: 'Internal', tone: 'internal' };
  }
  return null;
}

export function projectBadgeDetailsFromDisplayName(displayName: string): ProjectBadgeDetails | null {
  return projectBadgeDetails(accountCodeFromDisplayName(displayName));
}
