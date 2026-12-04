import { BadRequestException } from '@nestjs/common';
import {
  normalizeCareAvailability,
  writeCareAfterUserCreate,
} from './care-availability.rules';

const active = (
  id: string,
  category: string,
  label: string,
  deletedAt: Date | null = null,
) => ({ id, orgId: 'org-1', category, label, deletedAt });

describe('normalizeCareAvailability', () => {
  const catalogs = [
    active('emp-ft', 'CARE_EMPLOYMENT_TYPE', 'Full Time'),
    active('emp-pt', 'CARE_EMPLOYMENT_TYPE', 'Part Time'),
    active('miles-depends', 'CARE_MILES', 'Depends'),
    active('miles-1', 'CARE_MILES', '1-5'),
    active('range-am', 'CARE_TIME_RANGE', '7am-9am'),
    active('ois-basic', 'CARE_OIS_LEVEL', 'Basic'),
    active('retired', 'CARE_LANGUAGE', 'Spanish', new Date('2026-01-01')),
  ];

  it('rejects two employment types', () => {
    const result = normalizeCareAvailability({
      orgId: 'org-1',
      oisCertification: false,
      aboutMe: null,
      existingConfigIds: [],
      configs: catalogs,
      selections: [{ systemConfigId: 'emp-ft' }, { systemConfigId: 'emp-pt' }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/one choice/i);
  });

  it('rejects a newly selected retired option and keeps one already selected', () => {
    const fresh = normalizeCareAvailability({
      orgId: 'org-1',
      oisCertification: false,
      aboutMe: null,
      existingConfigIds: [],
      configs: catalogs,
      selections: [{ systemConfigId: 'retired' }],
    });
    expect(fresh.ok).toBe(false);

    const kept = normalizeCareAvailability({
      orgId: 'org-1',
      oisCertification: false,
      aboutMe: null,
      existingConfigIds: ['retired'],
      configs: catalogs,
      selections: [{ systemConfigId: 'retired', explanation: 'nope' }],
    });
    expect(kept.ok).toBe(true);
    if (kept.ok) {
      expect(kept.selections[0].retired).toBe(true);
      expect(kept.selections[0].explanation).toBeNull();
    }
  });

  it('rejects two mile choices', () => {
    const result = normalizeCareAvailability({
      orgId: 'org-1',
      oisCertification: false,
      aboutMe: null,
      existingConfigIds: [],
      configs: catalogs,
      selections: [
        { systemConfigId: 'miles-depends', explanation: '  only nearby  ' },
        { systemConfigId: 'miles-1', explanation: 'ignore' },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/one choice/i);
  });

  it('keeps a trimmed Depends explanation and drops any other explanation', () => {
    const result = normalizeCareAvailability({
      orgId: 'org-1',
      oisCertification: false,
      aboutMe: null,
      existingConfigIds: [],
      configs: catalogs,
      selections: [
        { systemConfigId: 'miles-depends', explanation: '  only nearby  ' },
      ],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.selections[0].explanation).toBe('only nearby');
  });

  it('drops OIS levels when certification is No and requires a weekday on time ranges', () => {
    const dropped = normalizeCareAvailability({
      orgId: 'org-1',
      oisCertification: false,
      aboutMe: 'Hello',
      existingConfigIds: [],
      configs: catalogs,
      selections: [
        { systemConfigId: 'ois-basic' },
        { systemConfigId: 'range-am', weekday: 'MONDAY' },
      ],
    });
    expect(dropped.ok).toBe(true);
    if (dropped.ok) {
      expect(dropped.selections.map((row) => row.systemConfigId)).toEqual([
        'range-am',
      ]);
    }

    const missingDay = normalizeCareAvailability({
      orgId: 'org-1',
      oisCertification: true,
      aboutMe: null,
      existingConfigIds: [],
      configs: catalogs,
      selections: [{ systemConfigId: 'range-am' }],
    });
    expect(missingDay.ok).toBe(false);
  });
});

describe('writeCareAfterUserCreate', () => {
  it('does not write when create produced no user', async () => {
    const replace = jest.fn();
    const removeUser = jest.fn();
    await writeCareAfterUserCreate(
      { replace, removeUser },
      { userId: null, roleSlug: 'DSP', careAvailability: { selections: [] } },
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it('deletes the new user when the care write fails', async () => {
    const replace = jest.fn().mockRejectedValue(new BadRequestException('bad'));
    const removeUser = jest.fn();
    await expect(
      writeCareAfterUserCreate(
        { replace, removeUser },
        {
          userId: 'user-1',
          roleSlug: 'DSP',
          careAvailability: { selections: [] },
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(removeUser).toHaveBeenCalledWith('user-1');
  });

  it('rejects with the original care error when removeUser also fails', async () => {
    const original = new BadRequestException('bad');
    const replace = jest.fn().mockRejectedValue(original);
    const removeUser = jest.fn().mockRejectedValue(new Error('cleanup failed'));
    await expect(
      writeCareAfterUserCreate(
        { replace, removeUser },
        {
          userId: 'user-1',
          roleSlug: 'DSP',
          careAvailability: { selections: [] },
        },
      ),
    ).rejects.toBe(original);
    expect(removeUser).toHaveBeenCalledWith('user-1');
  });
});
