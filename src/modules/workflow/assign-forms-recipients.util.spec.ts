import { Repository } from 'typeorm';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import {
  getAssignToAssociatedDsps,
  normalizeAssignFormsAssigneeRoles,
  normalizeAssignFormsAssigneeSelections,
  resolveAssignFormsRecipientUserIds,
  WORKFLOW_ASSIGN_FORMS_ALL,
  WORKFLOW_ASSIGN_FORMS_ROLES,
} from './assign-forms-recipients.util';

function mockOrgUserRepo(rows: { id: string }[]): Repository<OrgUser> {
  const qb = {
    innerJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue(rows),
  };
  return {
    createQueryBuilder: jest.fn().mockReturnValue(qb),
  } as unknown as Repository<OrgUser>;
}

describe('assign-forms-recipients.util', () => {
  it('defaults assign to associated DSPs when flag is missing', () => {
    expect(getAssignToAssociatedDsps({})).toBe(true);
    expect(getAssignToAssociatedDsps({ assignToAssociatedDsps: false })).toBe(
      false,
    );
  });

  it('returns empty assignee roles unless explicitly configured', () => {
    expect(normalizeAssignFormsAssigneeRoles({})).toEqual([]);
    expect(normalizeAssignFormsAssigneeSelections({})).toEqual({});
  });

  it('resolves all DSPs linked to the trigger client', async () => {
    const orgUserRepo = mockOrgUserRepo([{ id: 'dsp-1' }, { id: 'dsp-2' }]);
    const caregiverPatientRepo = {
      find: jest
        .fn()
        .mockResolvedValue([{ userId: 'dsp-1' }, { userId: 'dsp-2' }]),
    } as unknown as Repository<CaregiverPatient>;

    const ids = await resolveAssignFormsRecipientUserIds(
      orgUserRepo,
      caregiverPatientRepo,
      'org-1',
      'client-1',
      {
        assignToAssociatedDsps: false,
        assigneeRoles: [WORKFLOW_ASSIGN_FORMS_ROLES.DSP],
        assigneeSelections: {
          [WORKFLOW_ASSIGN_FORMS_ROLES.DSP]: [WORKFLOW_ASSIGN_FORMS_ALL],
        },
      },
    );

    expect(ids.sort()).toEqual(['dsp-1', 'dsp-2'].sort());
  });

  it('resolves specific DSP ids when ALL is not selected', async () => {
    const orgUserRepo = mockOrgUserRepo([{ id: 'dsp-9' }]);
    const caregiverPatientRepo = {
      find: jest.fn(),
    } as unknown as Repository<CaregiverPatient>;

    const ids = await resolveAssignFormsRecipientUserIds(
      orgUserRepo,
      caregiverPatientRepo,
      'org-1',
      'client-1',
      {
        assignToAssociatedDsps: false,
        assigneeRoles: [WORKFLOW_ASSIGN_FORMS_ROLES.DSP],
        assigneeSelections: {
          [WORKFLOW_ASSIGN_FORMS_ROLES.DSP]: ['dsp-9'],
        },
      },
    );

    expect(ids).toEqual(['dsp-9']);
  });
});
