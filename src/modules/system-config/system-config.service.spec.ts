import { BadRequestException } from '@nestjs/common';
import { SystemConfigService } from './system-config.service';
import {
  SystemConfig,
  SystemConfigCategory,
} from './entities/system-config.entity';

const CATEGORY_KEY = 'SUPPORT_NEEDS_ADL_IADL';

function option(
  id: string,
  label: string,
  metadata: Record<string, unknown>,
): SystemConfig {
  return {
    id,
    orgId: 'org-1',
    category: SystemConfigCategory.CARE_PLAN_OPTION,
    label,
    isSystem: false,
    isActive: true,
    sortOrder: 0,
    metadata: { categoryKey: CATEGORY_KEY, ...metadata },
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };
}

describe('SystemConfigService care plan option parents', () => {
  let service: SystemConfigService;
  let options: SystemConfig[];
  let repo: {
    findOne: jest.Mock;
    find: jest.Mock;
    save: jest.Mock;
    softRemove: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let childCount: number;

  beforeEach(() => {
    options = [
      option('beh', 'Behaviors', { isParent: true }),
      option('dress', 'Dressing', { isParent: true }),
      option('comm', 'Communication', { isParent: false }),
      option('transfer', 'Transferring and Positioning', {
        parentId: 'beh',
        parentIds: ['beh'],
      }),
    ];
    childCount = 0;
    const qb = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      withDeleted: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
      getCount: jest.fn().mockImplementation(() => Promise.resolve(childCount)),
    };
    repo = {
      findOne: jest
        .fn()
        .mockImplementation(({ where }: { where: { id: string } }) =>
          Promise.resolve(options.find((o) => o.id === where.id) ?? null),
        ),
      find: jest
        .fn()
        .mockImplementation(
          ({ where }: { where: { category: SystemConfigCategory } }) =>
            Promise.resolve(
              where.category === SystemConfigCategory.CARE_PLAN_CATEGORY
                ? [
                    {
                      id: 'cat',
                      category: SystemConfigCategory.CARE_PLAN_CATEGORY,
                      metadata: { key: CATEGORY_KEY },
                    },
                  ]
                : options,
            ),
        ),
      save: jest.fn().mockImplementation((row: SystemConfig) =>
        Promise.resolve(row),
      ),
      softRemove: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(qb),
    };
    service = new SystemConfigService(repo as never);
  });

  it('stores several parents and mirrors the first into parentId', async () => {
    const result = await service.update('transfer', 'org-1', {
      metadata: { categoryKey: CATEGORY_KEY, parentIds: ['beh', 'dress'] },
    });
    const saved = result.data as SystemConfig;
    expect(saved.metadata?.parentIds).toEqual(['beh', 'dress']);
    expect(saved.metadata?.parentId).toBe('beh');
  });

  it('maps a legacy parentId to parentIds', async () => {
    const result = await service.update('transfer', 'org-1', {
      metadata: { categoryKey: CATEGORY_KEY, parentId: 'dress' },
    });
    const saved = result.data as SystemConfig;
    expect(saved.metadata?.parentIds).toEqual(['dress']);
    expect(saved.metadata?.parentId).toBe('dress');
  });

  it('keeps existing parents when the payload does not touch them', async () => {
    options[3].metadata = {
      ...options[3].metadata,
      parentIds: ['beh', 'dress'],
    };
    const result = await service.update('transfer', 'org-1', {
      metadata: { categoryKey: CATEGORY_KEY, isRequired: true },
    });
    const saved = result.data as SystemConfig;
    expect(saved.metadata?.parentIds).toEqual(['beh', 'dress']);
  });

  it('writes parentIds for a legacy row that only stored parentId', async () => {
    options[3].metadata = { categoryKey: CATEGORY_KEY, parentId: 'beh' };
    const result = await service.update('transfer', 'org-1', {
      metadata: { categoryKey: CATEGORY_KEY, isRequired: true },
    });
    const saved = result.data as SystemConfig;
    expect(saved.metadata?.parentIds).toEqual(['beh']);
    expect(saved.metadata?.parentId).toBe('beh');
  });

  it('derives parentIds for legacy rows when they are read', async () => {
    options[3].metadata = { categoryKey: CATEGORY_KEY, parentId: 'beh' };
    const result = await service.findLookupByCategory(
      'org-1',
      SystemConfigCategory.CARE_PLAN_OPTION,
    );
    const rows = result.data as Array<{
      id: string;
      metadata: SystemConfig['metadata'];
    }>;
    const transfer = rows.find((row) => row.id === 'transfer');
    expect(transfer?.metadata?.parentIds).toEqual(['beh']);
    expect(transfer?.metadata?.parentId).toBe('beh');
    expect(options[3].metadata).toEqual({
      categoryKey: CATEGORY_KEY,
      parentId: 'beh',
    });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('clears every parent with an empty list', async () => {
    const result = await service.update('transfer', 'org-1', {
      metadata: { categoryKey: CATEGORY_KEY, parentIds: [] },
    });
    const saved = result.data as SystemConfig;
    expect(saved.metadata?.parentIds).toEqual([]);
    expect(saved.metadata?.parentId).toBeNull();
  });

  it('rejects a parent that is not flagged as a parent item', async () => {
    await expect(
      service.update('transfer', 'org-1', {
        metadata: { categoryKey: CATEGORY_KEY, parentIds: ['beh', 'comm'] },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects an item listed as its own parent', async () => {
    await expect(
      service.update('beh', 'org-1', {
        metadata: {
          categoryKey: CATEGORY_KEY,
          isParent: true,
          parentIds: ['dress', 'beh'],
        },
      }),
    ).rejects.toThrow('An item cannot be its own parent');
  });

  it('rejects a cycle through a second parent', async () => {
    options[1].metadata = { ...options[1].metadata, parentIds: ['beh'] };
    await expect(
      service.update('beh', 'org-1', {
        metadata: {
          categoryKey: CATEGORY_KEY,
          isParent: true,
          parentIds: ['dress'],
        },
      }),
    ).rejects.toThrow('An item cannot be moved under one of its own sub-items');
  });

  it('refuses to delete a parent that still has sub-items', async () => {
    childCount = 1;
    await expect(service.remove('dress', 'org-1')).rejects.toThrow(
      BadRequestException,
    );
    expect(repo.softRemove).not.toHaveBeenCalled();
  });
});
