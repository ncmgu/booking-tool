import { describe, expect, it } from 'vitest';
import { accountCodeFromDisplayName, projectBadgeDetails, projectBadgeDetailsFromDisplayName } from './projectBadges';

describe('project badge details', () => {
  it('classifies known project number prefixes', () => {
    expect(projectBadgeDetails('DLSE123456')).toEqual({ label: 'Support', tone: 'support' });
    expect(projectBadgeDetails('DLPS123456')).toEqual({ label: 'Presales', tone: 'presales' });
    expect(projectBadgeDetails('DL25-00486')).toEqual({ label: 'Internal', tone: 'internal' });
    expect(projectBadgeDetails('DL25123456')).toEqual({ label: 'Internal', tone: 'internal' });
  });

  it('leaves normal customer codes unbadged', () => {
    expect(projectBadgeDetails('DLZH123456')).toBeNull();
  });

  it('reads a project code from a display name', () => {
    expect(accountCodeFromDisplayName('DLSE123456 - Support Customer')).toBe('DLSE123456');
    expect(projectBadgeDetailsFromDisplayName('DL25-00486 - Internal Platform')).toEqual({
      label: 'Internal',
      tone: 'internal'
    });
  });
});
