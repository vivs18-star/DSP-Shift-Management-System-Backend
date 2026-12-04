import { NotFoundException } from '@nestjs/common';

import { DSP_VIEW_BLOCK_DEFAULT_ORDER } from './dsp-view-block-order';
import { OrganizationService } from './organization.service';

describe('OrganizationService.updateSettings', () => {
  const org = {
    id: 'org-1',
    geofenceTolerance: 100,
    geofenceSuggestionClockInCount: 3,
    dataRetention: 7,
    dspViewBlockOrder: null,
  };

  const makeService = () => {
    const organizationRepository = {
      findOne: jest.fn().mockResolvedValue(org),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const orgUserRepository = {
      findOne: jest.fn().mockResolvedValue(null),
    };
    const activityLogger = {
      success: jest.fn(),
      failure: jest.fn(),
    };
    const actionItemService = {
      resetGeofenceSuggestionThresholdCycle: jest
        .fn()
        .mockResolvedValue(undefined),
    };
    const service = new OrganizationService(
      organizationRepository as never,
      orgUserRepository as never,
      activityLogger as never,
      actionItemService as never,
      { seedCareAvailabilityForOrg: jest.fn() } as never,
      {
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue({ id: 'unity-admin-id' }),
        }),
        create: jest.fn((row: Record<string, unknown>) => row),
        save: jest.fn(),
      } as never,
    );
    return {
      service,
      organizationRepository,
      activityLogger,
      actionItemService,
    };
  };

  it('patches only dspViewBlockOrder when that field is sent', async () => {
    const { service, organizationRepository } = makeService();
    const next = [...DSP_VIEW_BLOCK_DEFAULT_ORDER].reverse();

    await service.updateSettings(
      'org-1',
      { dspViewBlockOrder: next },
      'user-1',
    );

    expect(organizationRepository.update).toHaveBeenCalledWith('org-1', {
      updatedBy: 'user-1',
      dspViewBlockOrder: next,
    });
  });

  it('patches mileageLowBalanceThreshold when sent', async () => {
    const { service, organizationRepository } = makeService();

    await service.updateSettings(
      'org-1',
      { mileageLowBalanceThreshold: 5 },
      'user-1',
    );

    expect(organizationRepository.update).toHaveBeenCalledWith('org-1', {
      updatedBy: 'user-1',
      mileageLowBalanceThreshold: 5,
    });
  });

  it('does not include dspViewBlockOrder when it is omitted', async () => {
    const { service, organizationRepository } = makeService();

    await service.updateSettings('org-1', { geofenceTolerance: 50 }, 'user-1');

    const patch = organizationRepository.update.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(patch).toEqual({
      updatedBy: 'user-1',
      geofenceTolerance: 50,
    });
    expect(patch).not.toHaveProperty('dspViewBlockOrder');
  });

  it('throws when the organization is missing', async () => {
    const { service, organizationRepository, activityLogger } = makeService();
    organizationRepository.findOne.mockResolvedValue(null);

    await expect(
      service.updateSettings('missing', {
        dspViewBlockOrder: [...DSP_VIEW_BLOCK_DEFAULT_ORDER],
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(activityLogger.failure).toHaveBeenCalled();
  });

  it('resets geofence suggestion alerts when clock-in count changes', async () => {
    const { service, actionItemService, organizationRepository } =
      makeService();

    await service.updateSettings(
      'org-1',
      { geofenceSuggestionClockInCount: 5 },
      'user-1',
    );

    expect(organizationRepository.update).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        geofenceSuggestionClockInCount: 5,
        geofenceSuggestionCycleStartedAt: expect.any(Date),
      }),
    );
    expect(
      actionItemService.resetGeofenceSuggestionThresholdCycle,
    ).toHaveBeenCalledWith('org-1');
  });

  it('does not reset geofence suggestion alerts when only geofence tolerance changes', async () => {
    const { service, actionItemService } = makeService();

    await service.updateSettings('org-1', { geofenceTolerance: 400 }, 'user-1');

    expect(
      actionItemService.resetGeofenceSuggestionThresholdCycle,
    ).not.toHaveBeenCalled();
  });

  it('soft-deletes an existing organization', async () => {
    const organizationRepository = {
      findOne: jest.fn().mockResolvedValue(org),
      softDelete: jest.fn().mockResolvedValue(undefined),
    };
    const service = new OrganizationService(
      organizationRepository as never,
      { findOne: jest.fn() } as never,
      { success: jest.fn(), failure: jest.fn() } as never,
      { resetGeofenceSuggestionThresholdCycle: jest.fn() } as never,
      { seedCareAvailabilityForOrg: jest.fn() } as never,
      { createQueryBuilder: jest.fn() } as never,
    );

    await expect(service.remove('org-1')).resolves.toEqual({
      id: 'org-1',
      deleted: true,
    });
    expect(organizationRepository.softDelete).toHaveBeenCalledWith('org-1');
  });

  it('throws when soft-deleting a missing organization', async () => {
    const organizationRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      softDelete: jest.fn(),
    };
    const service = new OrganizationService(
      organizationRepository as never,
      { findOne: jest.fn() } as never,
      { success: jest.fn(), failure: jest.fn() } as never,
      { resetGeofenceSuggestionThresholdCycle: jest.fn() } as never,
      { seedCareAvailabilityForOrg: jest.fn() } as never,
      { createQueryBuilder: jest.fn() } as never,
    );

    await expect(service.remove('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(organizationRepository.softDelete).not.toHaveBeenCalled();
  });

  it('does not reset geofence suggestion alerts when clock-in count is unchanged', async () => {
    const { service, actionItemService, organizationRepository } =
      makeService();
    organizationRepository.findOne.mockResolvedValue({
      ...org,
      geofenceSuggestionClockInCount: 3,
    });

    await service.updateSettings(
      'org-1',
      { geofenceSuggestionClockInCount: 3 },
      'user-1',
    );

    expect(
      actionItemService.resetGeofenceSuggestionThresholdCycle,
    ).not.toHaveBeenCalled();
  });
});
