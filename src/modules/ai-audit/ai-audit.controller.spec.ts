import { DECORATOR_ROLES_KEY, Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { AiAuditController } from './ai-audit.controller';
import { AiAuditPeriodType } from './ai-audit.constants';
import type { AiAuditService } from './ai-audit.service';

const ORG_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-000000000002';

const mockUser = {
  id: USER_ID,
  org_id: ORG_ID,
  role: Roles.ADMIN,
} as AuthTokenPayload;

describe('AiAuditController', () => {
  const service = {
    listRuns: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    getRun: jest.fn().mockResolvedValue({ id: 'run-1' }),
    getTrend: jest.fn().mockResolvedValue([]),
    triggerManualAudit: jest
      .fn()
      .mockResolvedValue({ run: { id: 'run-1' }, executed: false }),
  };
  const controller = new AiAuditController(
    service as unknown as AiAuditService,
  );

  /* eslint-disable @typescript-eslint/unbound-method */
  it.each([
    ['listRuns', AiAuditController.prototype.listRuns],
    ['getRun', AiAuditController.prototype.getRun],
    ['getTrend', AiAuditController.prototype.getTrend],
    ['triggerRun', AiAuditController.prototype.triggerRun],
  ])('restricts %s to ADMIN and SUPERADMIN', (_name, handler) => {
    expect(Reflect.getMetadata(DECORATOR_ROLES_KEY, handler)).toEqual([
      Roles.ADMIN,
      Roles.SUPERADMIN,
    ]);
  });
  /* eslint-enable @typescript-eslint/unbound-method */

  it('scopes reads to the caller organization', async () => {
    await controller.listRuns(mockUser, {});
    expect(service.listRuns).toHaveBeenCalledWith(ORG_ID, {});
    await controller.getRun(mockUser, 'run-1');
    expect(service.getRun).toHaveBeenCalledWith(ORG_ID, 'run-1');
  });

  it('triggers a manual audit for the caller organization', async () => {
    const dto = { periodType: AiAuditPeriodType.MONTHLY };
    const response = await controller.triggerRun(mockUser, dto);
    expect(service.triggerManualAudit).toHaveBeenCalledWith(
      ORG_ID,
      USER_ID,
      dto,
    );
    expect(response.data).toEqual({ id: 'run-1', executed: false });
  });
});
