import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Roles } from '@common/constants';
import { MedicalProfessionalType } from './entities/shift-medical-professional-visit.entity';
import { ShiftMedicalProfessionalVisitService } from './shift-medical-professional-visit.service';

describe('ShiftMedicalProfessionalVisitService', () => {
  const visitRowRepo = {
    insert: jest.fn(),
    upsert: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    findOneOrFail: jest.fn(),
  };
  const visitRepo = {
    findOne: jest.fn(),
  };

  let service: ShiftMedicalProfessionalVisitService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ShiftMedicalProfessionalVisitService(
      visitRowRepo as never,
      visitRepo as never,
    );
  });

  it('denies DSP write access to another DSP shift', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'visit-1',
      orgId: 'org-1',
      dspId: 'dsp-other',
    });

    await expect(
      service.create(
        {
          id: 'row-1',
          visitId: 'visit-1',
          professionalType: MedicalProfessionalType.THERAPIST,
          visitedAt: '2026-10-14T15:15:00.000Z',
          reason: 'therapy',
        },
        {
          id: 'dsp-1',
          org_id: 'org-1',
          role: Roles.DSP,
        },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns not found when shift is outside org', async () => {
    visitRepo.findOne.mockResolvedValue(null);

    await expect(
      service.listForShift('visit-missing', {
        id: 'dsp-1',
        org_id: 'org-1',
        role: Roles.DSP,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates a visit-scoped medical professional visit', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'visit-1',
      orgId: 'org-1',
      dspId: 'dsp-1',
    });
    visitRowRepo.insert.mockResolvedValue(undefined);
    visitRowRepo.findOneOrFail.mockResolvedValue({
      id: 'row-1',
      visitId: 'visit-1',
      professionalType: MedicalProfessionalType.THERAPIST,
      otherProfessionalType: null,
      visitedAt: new Date('2026-10-14T15:15:00.000Z'),
      reason: 'therapy',
      createdByUserId: 'dsp-1',
      clientUpdatedAt: new Date('2026-10-14T15:15:00.000Z'),
      createdAt: new Date('2026-10-14T15:15:00.000Z'),
    });

    const row = await service.create(
      {
        id: 'row-1',
        visitId: 'visit-1',
        professionalType: MedicalProfessionalType.THERAPIST,
        visitedAt: '2026-10-14T15:15:00.000Z',
        reason: 'therapy',
      },
      {
        id: 'dsp-1',
        org_id: 'org-1',
        role: Roles.DSP,
      },
    );

    expect(visitRowRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'row-1',
        orgId: 'org-1',
        visitId: 'visit-1',
        professionalType: MedicalProfessionalType.THERAPIST,
        reason: 'therapy',
      }),
    );
    expect(row.id).toBe('row-1');
  });
});
