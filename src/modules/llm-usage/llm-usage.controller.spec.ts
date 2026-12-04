import { DECORATOR_ROLES_KEY, Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { LlmUsageController } from './llm-usage.controller';
import { LlmUsageService } from './llm-usage.service';
import type {
  LlmUsageQueryDto,
  LlmUsageRecordsQueryDto,
} from './dto/llm-usage-query.dto';

const ORG_ID = '00000000-0000-4000-8000-000000000001';

const mockUser = {
  id: '00000000-0000-4000-8000-000000000002',
  org_id: ORG_ID,
  role: Roles.SUPERADMIN,
} as AuthTokenPayload;

describe('LlmUsageController', () => {
  let controller: LlmUsageController;
  let service: jest.Mocked<
    Pick<LlmUsageService, 'getDashboard' | 'getRecords' | 'getFilterOptions'>
  >;

  beforeEach(() => {
    service = {
      getDashboard: jest.fn().mockResolvedValue({ kpis: {} }),
      getRecords: jest
        .fn()
        .mockResolvedValue({ items: [], total: 0, page: 1, limit: 50 }),
      getFilterOptions: jest.fn().mockResolvedValue({
        features: [],
        models: [],
        statuses: [],
        users: [],
      }),
    };
    controller = new LlmUsageController(service as unknown as LlmUsageService);
  });

  describe('role metadata', () => {
    const superAdminOnly = [Roles.SUPERADMIN];

    /* Reflect.getMetadata reads Nest SetMetadata on the handler function. */
    /* eslint-disable @typescript-eslint/unbound-method */
    it('restricts getDashboard to SUPERADMIN', () => {
      expect(
        Reflect.getMetadata(
          DECORATOR_ROLES_KEY,
          LlmUsageController.prototype.getDashboard,
        ),
      ).toEqual(superAdminOnly);
    });

    it('restricts getRecords to SUPERADMIN', () => {
      expect(
        Reflect.getMetadata(
          DECORATOR_ROLES_KEY,
          LlmUsageController.prototype.getRecords,
        ),
      ).toEqual(superAdminOnly);
    });

    it('restricts getFilterOptions to SUPERADMIN', () => {
      expect(
        Reflect.getMetadata(
          DECORATOR_ROLES_KEY,
          LlmUsageController.prototype.getFilterOptions,
        ),
      ).toEqual(superAdminOnly);
    });
    /* eslint-enable @typescript-eslint/unbound-method */
  });

  describe('org scoping', () => {
    it('forwards org_id and query to getDashboard', async () => {
      const query = { startDate: '2026-01-01' } as LlmUsageQueryDto;
      await controller.getDashboard(mockUser, query);
      expect(service.getDashboard).toHaveBeenCalledWith(ORG_ID, query);
    });

    it('forwards org_id and query to getRecords', async () => {
      const query = { page: 2, limit: 25 } as LlmUsageRecordsQueryDto;
      await controller.getRecords(mockUser, query);
      expect(service.getRecords).toHaveBeenCalledWith(ORG_ID, query);
    });

    it('forwards org_id and query to getFilterOptions', async () => {
      const query = { endDate: '2026-01-31' } as LlmUsageQueryDto;
      await controller.getFilterOptions(mockUser, query);
      expect(service.getFilterOptions).toHaveBeenCalledWith(ORG_ID, query);
    });

    it('uses the orgId filter instead of the caller org when provided', async () => {
      const otherOrg = '00000000-0000-4000-8000-000000000003';
      const query = { orgId: otherOrg } as LlmUsageQueryDto;
      await controller.getDashboard(mockUser, query);
      expect(service.getDashboard).toHaveBeenCalledWith(otherOrg, query);
    });
  });
});
