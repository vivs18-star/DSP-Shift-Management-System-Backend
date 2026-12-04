import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Roles } from '@common/constants';
import { PreviousSessionReviewService } from './previous-session-review.service';

describe('PreviousSessionReviewService', () => {
  let service: PreviousSessionReviewService;
  let visitRepo: {
    findOne: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let itemRepo: { find: jest.Mock };
  let userRepo: { findOne: jest.Mock };
  let qb: {
    where: jest.Mock;
    andWhere: jest.Mock;
    orderBy: jest.Mock;
    addOrderBy: jest.Mock;
    limit: jest.Mock;
    getOne: jest.Mock;
  };

  const dspUser = {
    id: 'dsp-current',
    org_id: 'org-1',
    role: Roles.DSP,
  };

  const currentVisit = {
    id: 'visit-current',
    orgId: 'org-1',
    clientId: 'client-1',
    dspId: 'dsp-current',
  };

  beforeEach(() => {
    qb = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };
    visitRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(qb),
    };
    itemRepo = { find: jest.fn() };
    userRepo = { findOne: jest.fn() };
    service = new PreviousSessionReviewService(
      visitRepo as never,
      itemRepo as never,
      userRepo as never,
    );
  });

  it('returns null when no prior visit exists', async () => {
    visitRepo.findOne.mockResolvedValue(currentVisit);
    qb.getOne.mockResolvedValue(null);

    await expect(
      service.getPreviousSessionReview('visit-current', dspUser as never),
    ).resolves.toBeNull();
  });

  it('resolves prior visit without filtering by dspId', async () => {
    visitRepo.findOne.mockResolvedValue(currentVisit);
    qb.getOne.mockResolvedValue({
      id: 'visit-prior',
      dspId: 'dsp-other',
      notes: 'Prior summary',
      endedAt: new Date('2026-08-06T20:00:00.000Z'),
      submittedAt: new Date('2026-08-06T20:05:00.000Z'),
      serviceType: 'PCA',
      clientPresent: true,
      clientPresentNote: 'home',
      medicationReviewed: false,
      medicationReviewedNote: null,
      followUp: false,
      followUpNote: null,
      safetyCheck: true,
      safetyCheckNote: 'ok',
    });
    itemRepo.find.mockResolvedValue([
      {
        sourceLabelKey: 'label-1',
        label: 'Meds',
        status: 'COMPLETED',
        comment: 'Given at 8am',
      },
      {
        sourceLabelKey: 'label-2',
        label: 'Walk',
        status: 'PENDING',
        comment: null,
      },
    ]);
    userRepo.findOne.mockResolvedValue({
      id: 'dsp-other',
      firstName: 'Pat',
      lastName: 'Lee',
    });

    const result = await service.getPreviousSessionReview(
      'visit-current',
      dspUser,
    );

    expect(result).not.toBeNull();
    expect(result!.sourceVisitId).toBe('visit-prior');
    expect(result!.canAutofill).toBe(false);
    expect(result!.visitPrefill).toBeNull();
    expect(result!.summaryNotes).toBe('Prior summary');
    expect(result!.completedItems).toEqual([
      {
        sourceLabelKey: 'label-1',
        label: 'Meds',
        status: 'COMPLETED',
        comment: 'Given at 8am',
      },
    ]);

    const dspFilterCall = qb.andWhere.mock.calls.find(
      ([clause]) =>
        typeof clause === 'string' &&
        (clause.includes('caregiver_id') || clause.includes('dspId')),
    );
    expect(dspFilterCall).toBeUndefined();
  });

  it('sets canAutofill and visitPrefill when prior DSP matches', async () => {
    visitRepo.findOne.mockResolvedValue(currentVisit);
    qb.getOne.mockResolvedValue({
      id: 'visit-prior',
      dspId: 'dsp-current',
      notes: 'My notes',
      endedAt: new Date('2026-08-06T20:00:00.000Z'),
      submittedAt: new Date('2026-08-06T20:05:00.000Z'),
      serviceType: 'PCA',
      clientPresent: false,
      clientPresentNote: null,
      medicationReviewed: false,
      medicationReviewedNote: null,
      followUp: false,
      followUpNote: null,
      safetyCheck: false,
      safetyCheckNote: null,
    });
    itemRepo.find.mockResolvedValue([]);
    userRepo.findOne.mockResolvedValue({
      id: 'dsp-current',
      firstName: 'Sam',
      lastName: 'DSP',
    });

    const result = await service.getPreviousSessionReview(
      'visit-current',
      dspUser,
    );

    expect(result!.canAutofill).toBe(true);
    expect(result!.visitPrefill).toMatchObject({
      serviceType: 'PCA',
      notes: 'My notes',
      clientPresent: false,
    });
  });

  it('throws NotFoundException when current visit missing', async () => {
    visitRepo.findOne.mockResolvedValue(null);
    await expect(
      service.getPreviousSessionReview('missing', dspUser as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('throws ForbiddenException when DSP does not own the visit', async () => {
    visitRepo.findOne.mockResolvedValue({
      ...currentVisit,
      dspId: 'other-dsp',
    });
    await expect(
      service.getPreviousSessionReview('visit-current', dspUser as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
