import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@modules/roles/entities/role.entity';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import { ReleaseUpdateCategory } from './entities/release-update.entity';
import type { ReleaseUpdate } from './entities/release-update.entity';
import type { ReleaseUpdateRead } from './entities/release-update-read.entity';
import { Release } from './entities/release.entity';
import { ReleaseRoleTarget } from './entities/release-role-target.entity';
import { ReleaseUpdateService } from './release-update.service';

/** Repository surface the service touches; every member is a jest mock. */
type RepositoryMock = {
  find: jest.Mock;
  findOne: jest.Mock;
  save: jest.Mock;
  create: jest.Mock;
  remove: jest.Mock;
  count: jest.Mock;
  delete: jest.Mock;
  createQueryBuilder: jest.Mock;
};

/** Chainable query-builder stub that records which relations it join-selected. */
type QueryBuilderMock = {
  joinedAliases: string[];
  paged: boolean;
  andWhere: jest.Mock;
  where: jest.Mock;
  select: jest.Mock;
  orderBy: jest.Mock;
  addOrderBy: jest.Mock;
  offset: jest.Mock;
  limit: jest.Mock;
  leftJoinAndSelect: jest.Mock;
  clone: jest.Mock;
  getCount: jest.Mock;
  getRawMany: jest.Mock;
  getMany: jest.Mock;
};

function makeQueryBuilderMock(
  results: {
    count?: number;
    rawIds?: { id: string }[];
    entities?: Release[];
  },
  registry: QueryBuilderMock[],
): QueryBuilderMock {
  const qb = {
    joinedAliases: [] as string[],
    paged: false,
  } as QueryBuilderMock;

  qb.andWhere = jest.fn(() => qb);
  qb.where = jest.fn(() => qb);
  qb.select = jest.fn(() => qb);
  qb.orderBy = jest.fn(() => qb);
  qb.addOrderBy = jest.fn(() => qb);
  qb.offset = jest.fn(() => {
    qb.paged = true;
    return qb;
  });
  qb.limit = jest.fn(() => {
    qb.paged = true;
    return qb;
  });
  qb.leftJoinAndSelect = jest.fn((_relation: string, alias: string) => {
    qb.joinedAliases.push(alias);
    return qb;
  });
  qb.clone = jest.fn(() => makeQueryBuilderMock(results, registry));
  qb.getCount = jest.fn().mockResolvedValue(results.count ?? 0);
  qb.getRawMany = jest.fn().mockResolvedValue(results.rawIds ?? []);
  qb.getMany = jest.fn().mockResolvedValue(results.entities ?? []);

  registry.push(qb);
  return qb;
}

type RepositoryMockOverrides = Partial<RepositoryMock>;

function makeRepositoryMock(
  overrides: RepositoryMockOverrides = {},
): RepositoryMock {
  return {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    save: jest.fn(),
    create: jest.fn(),
    remove: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    delete: jest.fn().mockResolvedValue(undefined),
    createQueryBuilder: jest.fn(),
    ...overrides,
  };
}

describe('ReleaseUpdateService', () => {
  const releaseId = '11111111-1111-4111-8111-111111111111';
  const firstUpdateId = '22222222-2222-4222-8222-222222222222';
  const secondUpdateId = '33333333-3333-4333-8333-333333333333';
  const foreignUpdateId = '55555555-5555-4555-8555-555555555555';
  const userId = '44444444-4444-4444-8444-444444444444';
  const now = new Date('2026-09-08T00:00:00.000Z');
  const storedVideoKey =
    'release-updates/22222222-2222-4222-8222-222222222222/clip.mp4';

  function makeUpdate(
    overrides: Partial<ReleaseUpdate> & { id: string },
  ): ReleaseUpdate {
    return {
      releaseId,
      featureKey: overrides.featureKey ?? 'feature',
      title: overrides.title ?? 'Feature',
      summary: overrides.summary ?? 'Summary',
      category: overrides.category ?? ReleaseUpdateCategory.NEW_FEATURE,
      module: null,
      videoUrl: null,
      videoStorageKey: null,
      videoOriginalName: null,
      videoMimeType: null,
      videoByteSize: null,
      docsUrl: null,
      sortOrder: 0,
      createdBy: null,
      updatedBy: null,
      createdAt: now,
      updatedAt: now,
      reads: [],
      ...overrides,
    } as ReleaseUpdate;
  }

  function makeRelease(overrides: Partial<Release> = {}): Release {
    const updates = overrides.updates ?? [
      makeUpdate({
        id: firstUpdateId,
        featureKey: 'first',
        title: 'First',
        summary: 'First summary',
        sortOrder: 0,
      }),
    ];
    return {
      id: releaseId,
      version: '1.2.3',
      title: 'Release',
      releasedAt: now,
      published: false,
      targetAllUsers: true,
      roleTargets: [],
      createdBy: userId,
      updatedBy: userId,
      createdAt: now,
      updatedAt: now,
      updates,
      ...overrides,
    } as Release;
  }

  function makeRead(
    overrides: Partial<ReleaseUpdateRead> & { releaseUpdateId: string },
  ): ReleaseUpdateRead {
    return {
      userId,
      openedAt: now,
      watchedAt: null,
      ...overrides,
    } as ReleaseUpdateRead;
  }

  function createService(params?: {
    releases?: Release[];
    reads?: ReleaseUpdateRead[];
    releaseRepo?: RepositoryMockOverrides;
    updateRepo?: RepositoryMockOverrides;
    readRepo?: RepositoryMockOverrides;
    roleRepo?: RepositoryMockOverrides;
    managerReleaseRepo?: RepositoryMockOverrides;
    managerUpdateRepo?: RepositoryMockOverrides;
    managerTargetRepo?: RepositoryMockOverrides;
    media?: { deleteStoredPath: jest.Mock };
  }) {
    const releaseRepository = makeRepositoryMock({
      find: jest.fn().mockResolvedValue(params?.releases ?? []),
      ...params?.releaseRepo,
    });
    const releaseUpdateRepository = makeRepositoryMock(params?.updateRepo);
    const readRepository = makeRepositoryMock({
      find: jest.fn().mockResolvedValue(params?.reads ?? []),
      create: jest.fn((value: Partial<ReleaseUpdateRead>) => value),
      ...params?.readRepo,
    });
    const roleRepository = makeRepositoryMock({
      count: jest.fn().mockResolvedValue(0),
      ...params?.roleRepo,
    });

    const managerReleaseRepo = params?.managerReleaseRepo
      ? makeRepositoryMock(params.managerReleaseRepo)
      : releaseRepository;
    const managerUpdateRepo = params?.managerUpdateRepo
      ? makeRepositoryMock(params.managerUpdateRepo)
      : releaseUpdateRepository;
    const managerTargetRepo = makeRepositoryMock({
      delete: jest.fn().mockResolvedValue(undefined),
      create: jest.fn((value: Partial<ReleaseRoleTarget>) => value),
      save: jest.fn((value: unknown) => Promise.resolve(value)),
      ...params?.managerTargetRepo,
    });

    const manager = {
      getRepository: (entity: unknown): RepositoryMock => {
        if (entity === Release) return managerReleaseRepo;
        if (entity === ReleaseRoleTarget) return managerTargetRepo;
        return managerUpdateRepo;
      },
    } as unknown as EntityManager;

    const dataSource = {
      transaction: jest.fn((cb: (entityManager: EntityManager) => unknown) =>
        cb(manager),
      ),
    };
    const media = params?.media ?? { deleteStoredPath: jest.fn() };

    const service = new ReleaseUpdateService(
      releaseRepository as unknown as Repository<Release>,
      releaseUpdateRepository as unknown as Repository<ReleaseUpdate>,
      readRepository as unknown as Repository<ReleaseUpdateRead>,
      roleRepository as unknown as Repository<Role>,
      dataSource as unknown as DataSource,
      media as never,
      {} as never,
    );

    return {
      service,
      releaseRepository,
      releaseUpdateRepository,
      readRepository,
      managerReleaseRepo,
      managerUpdateRepo,
      dataSource,
      media,
    };
  }

  it('rejects duplicate nested feature slugs before writing', async () => {
    const { service, dataSource } = createService();
    await expect(
      service.createManual(
        {
          version: '1.2.3',
          title: 'Release',
          releasedAt: '2026-09-08T00:00:00.000Z',
          updates: [
            {
              title: 'Better Search',
              summary: 'First',
              category: ReleaseUpdateCategory.ENHANCEMENT,
            },
            {
              title: 'Better Search!',
              summary: 'Second',
              category: ReleaseUpdateCategory.BUG_FIX,
            },
          ],
        },
        userId,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('returns nested per-update viewed state and filters unseen updates', async () => {
    const otherAuthorId = '66666666-6666-4666-8666-666666666666';
    const updates = [
      makeUpdate({
        id: firstUpdateId,
        featureKey: 'first',
        title: 'First',
        summary: 'First summary',
        sortOrder: 0,
      }),
      makeUpdate({
        id: secondUpdateId,
        featureKey: 'second',
        title: 'Second',
        summary: 'Second summary',
        category: ReleaseUpdateCategory.BUG_FIX,
        sortOrder: 1,
      }),
    ];
    const release = makeRelease({
      published: true,
      createdBy: otherAuthorId,
      updates,
    });
    const read = makeRead({
      releaseUpdateId: firstUpdateId,
      watchedAt: now,
    });
    const { service } = createService({ releases: [release], reads: [read] });

    const all = await service.listAllForUser(userId);
    expect(all[0].updates).toEqual([
      expect.objectContaining({
        id: firstUpdateId,
        viewed: true,
        watched: true,
      }),
      expect.objectContaining({
        id: secondUpdateId,
        viewed: false,
        watched: false,
      }),
    ]);

    const unseen = await service.listUnseenForUser(userId);
    expect(unseen).toHaveLength(1);
    expect(unseen[0].updates.map((update) => update.id)).toEqual([
      secondUpdateId,
    ]);
  });

  it('excludes releases authored by the current user from unseen results', async () => {
    const release = makeRelease({
      published: true,
      createdBy: userId,
      updates: [
        makeUpdate({
          id: firstUpdateId,
          featureKey: 'first',
          title: 'First',
          summary: 'First summary',
        }),
      ],
    });
    const { service } = createService({ releases: [release], reads: [] });

    await expect(service.listUnseenForUser(userId)).resolves.toEqual([]);
    await expect(service.listAllForUser(userId)).resolves.toHaveLength(1);
  });

  it('creates a release and nested updates in one transaction', async () => {
    const createdRelease = makeRelease({ updates: [] });
    const createdUpdate = makeUpdate({
      id: firstUpdateId,
      featureKey: 'better-search',
      title: 'Better Search',
      summary: 'Faster filters',
    });
    const managerReleaseRepo = makeRepositoryMock({
      create: jest.fn((value: Partial<Release>) => ({
        ...createdRelease,
        ...value,
      })),
      save: jest.fn((value: Partial<Release>) =>
        Promise.resolve({ ...createdRelease, ...value }),
      ),
    });
    const managerUpdateRepo = makeRepositoryMock({
      create: jest.fn((value: Partial<ReleaseUpdate>) => ({
        ...createdUpdate,
        ...value,
      })),
      save: jest.fn((value: Partial<ReleaseUpdate>) =>
        Promise.resolve({ ...createdUpdate, ...value, id: firstUpdateId }),
      ),
    });
    const { service, dataSource, releaseRepository, readRepository } =
      createService({
        managerReleaseRepo,
        managerUpdateRepo,
        releaseRepo: {
          findOne: jest
            .fn()
            .mockResolvedValue(
              makeRelease({ published: true, updates: [createdUpdate] }),
            ),
        },
      });

    const result = await service.createManual(
      {
        version: '1.2.3',
        title: 'Release',
        releasedAt: '2026-09-08T00:00:00.000Z',
        updates: [
          {
            title: 'Better Search',
            summary: 'Faster filters',
            category: ReleaseUpdateCategory.ENHANCEMENT,
          },
        ],
      },
      userId,
    );

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(managerReleaseRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        version: '1.2.3',
        published: true,
        createdBy: userId,
      }),
    );
    expect(managerUpdateRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        releaseId,
        featureKey: 'better-search',
        title: 'Better Search',
        sortOrder: 0,
      }),
    );
    expect(readRepository.save).toHaveBeenCalledWith([
      expect.objectContaining({
        releaseUpdateId: firstUpdateId,
        userId,
        watchedAt: null,
      }),
    ]);
    expect(releaseRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: releaseId } }),
    );
    expect(result.updates).toHaveLength(1);
    expect(result.published).toBe(true);
  });

  it('rejects child update ids that do not belong to the release', async () => {
    const release = makeRelease();
    const managerReleaseRepo = makeRepositoryMock({
      findOne: jest.fn().mockResolvedValue(release),
    });
    const managerUpdateRepo = makeRepositoryMock();
    const { service, dataSource, media } = createService({
      managerReleaseRepo,
      managerUpdateRepo,
    });

    await expect(
      service.updateManual(
        releaseId,
        {
          version: '1.2.3',
          title: 'Release',
          releasedAt: '2026-09-08T00:00:00.000Z',
          updates: [
            {
              id: foreignUpdateId,
              title: 'First',
              summary: 'First summary',
              category: ReleaseUpdateCategory.NEW_FEATURE,
            },
          ],
        },
        userId,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(managerReleaseRepo.save).not.toHaveBeenCalled();
    expect(managerUpdateRepo.save).not.toHaveBeenCalled();
    expect(managerUpdateRepo.remove).not.toHaveBeenCalled();
    expect(media.deleteStoredPath).not.toHaveBeenCalled();
  });

  it('updates nested children transactionally and cleans omitted stored video after commit', async () => {
    const kept = makeUpdate({
      id: firstUpdateId,
      featureKey: 'first',
      title: 'First',
      summary: 'First summary',
      sortOrder: 0,
    });
    const omitted = makeUpdate({
      id: secondUpdateId,
      featureKey: 'second',
      title: 'Second',
      summary: 'Second summary',
      videoStorageKey: storedVideoKey,
      sortOrder: 1,
    });
    const release = makeRelease({ updates: [kept, omitted] });
    const managerReleaseRepo = makeRepositoryMock({
      findOne: jest.fn().mockResolvedValue(release),
      save: jest.fn((value: Release) => Promise.resolve(value)),
    });
    const managerUpdateRepo = makeRepositoryMock({
      create: jest.fn((value: Partial<ReleaseUpdate>) => value),
      save: jest.fn((value: ReleaseUpdate) => Promise.resolve(value)),
    });
    const { service, dataSource, media } = createService({
      managerReleaseRepo,
      managerUpdateRepo,
      media: { deleteStoredPath: jest.fn().mockResolvedValue(undefined) },
      releaseRepo: {
        findOne: jest.fn().mockResolvedValue(
          makeRelease({
            title: 'Updated Release',
            updates: [
              makeUpdate({
                id: firstUpdateId,
                featureKey: 'first-renamed',
                title: 'First Renamed',
                summary: 'Updated summary',
              }),
            ],
          }),
        ),
      },
    });

    const result = await service.updateManual(
      releaseId,
      {
        version: '1.2.3',
        title: 'Updated Release',
        releasedAt: '2026-09-08T00:00:00.000Z',
        updates: [
          {
            id: firstUpdateId,
            title: 'First Renamed',
            summary: 'Updated summary',
            category: ReleaseUpdateCategory.NEW_FEATURE,
          },
        ],
      },
      userId,
    );

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(managerReleaseRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Updated Release' }),
    );
    expect(managerUpdateRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: firstUpdateId,
        featureKey: 'first-renamed',
        title: 'First Renamed',
        sortOrder: 0,
      }),
    );
    expect(managerUpdateRepo.remove).toHaveBeenCalledWith([omitted]);
    expect(media.deleteStoredPath).toHaveBeenCalledWith(storedVideoKey);
    expect(result.updates.map((update) => update.id)).toEqual([firstUpdateId]);
  });

  it('pages the admin list by release, not by joined update rows', async () => {
    const listed = [
      makeRelease({ version: '2.0.0', updates: [makeUpdate({})] }),
      makeRelease({
        id: '77777777-7777-4777-8777-777777777777',
        version: '1.0.0',
        updates: [makeUpdate({ id: secondUpdateId })],
      }),
    ];
    const builders: QueryBuilderMock[] = [];
    const { service } = createService({
      releaseRepo: {
        createQueryBuilder: jest.fn(() =>
          makeQueryBuilderMock(
            {
              count: 7,
              rawIds: listed.map((release) => ({ id: release.id })),
              entities: listed,
            },
            builders,
          ),
        ),
      },
    });

    const result = await service.listForAdmin({ page: '1', limit: '10' });

    // The total must come from the parent count, not the size of the page.
    expect(result.total).toBe(7);
    expect(result.rows).toHaveLength(2);

    // A LIMIT applied over join-selected updates is what silently dropped releases.
    const pagedBuilders = builders.filter((builder) => builder.paged);
    expect(pagedBuilders).toHaveLength(1);
    expect(pagedBuilders[0].joinedAliases).toEqual([]);

    const hydrating = builders.find((builder) =>
      builder.joinedAliases.includes('update'),
    );
    expect(hydrating?.paged).toBe(false);
    expect(hydrating?.where).toHaveBeenCalledWith('rel.id IN (:...ids)', {
      ids: listed.map((release) => release.id),
    });
  });

  it('returns an empty admin page without hydrating when nothing matches', async () => {
    const builders: QueryBuilderMock[] = [];
    const { service } = createService({
      releaseRepo: {
        createQueryBuilder: jest.fn(() =>
          makeQueryBuilderMock({ count: 0, rawIds: [] }, builders),
        ),
      },
    });

    const result = await service.listForAdmin({ page: '3', limit: '10' });

    expect(result).toEqual({
      rows: [],
      total: 0,
      currentPage: 3,
      pageSize: 10,
    });
    expect(
      builders.some((builder) => builder.joinedAliases.includes('update')),
    ).toBe(false);
  });

  it('deletes a release and stored child videos after the row is removed', async () => {
    const release = makeRelease({
      updates: [
        makeUpdate({
          id: firstUpdateId,
          videoStorageKey: storedVideoKey,
        }),
        makeUpdate({
          id: secondUpdateId,
          featureKey: 'second',
          title: 'Second',
        }),
      ],
    });
    const { service, releaseRepository, media } = createService({
      releaseRepo: {
        findOne: jest.fn().mockResolvedValue(release),
        remove: jest.fn().mockResolvedValue(release),
      },
      media: { deleteStoredPath: jest.fn().mockResolvedValue(undefined) },
    });

    await expect(service.deleteRelease(releaseId)).resolves.toEqual({
      id: releaseId,
    });
    expect(releaseRepository.remove).toHaveBeenCalledWith(release);
    expect(media.deleteStoredPath).toHaveBeenCalledWith(storedVideoKey);
    expect(media.deleteStoredPath).toHaveBeenCalledTimes(1);
  });

  it('marks all current child updates read when dismissing by release id', async () => {
    const updates = [
      makeUpdate({ id: firstUpdateId, featureKey: 'first', title: 'First' }),
      makeUpdate({
        id: secondUpdateId,
        featureKey: 'second',
        title: 'Second',
      }),
    ];
    const release = makeRelease({ published: true, updates });
    const existingRead = makeRead({ releaseUpdateId: firstUpdateId });
    const { service, readRepository, releaseRepository } = createService({
      readRepo: {
        find: jest.fn().mockResolvedValue([existingRead]),
        create: jest.fn((value: Partial<ReleaseUpdateRead>) => value),
        save: jest.fn().mockResolvedValue([]),
      },
      releaseRepo: {
        find: jest.fn().mockResolvedValue([release]),
      },
    });

    await expect(service.dismissForUser(userId, [releaseId])).resolves.toEqual({
      dismissed: 1,
    });

    expect(releaseRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        relations: { updates: true, roleTargets: true },
      }),
    );
    expect(readRepository.save).toHaveBeenCalledWith([
      expect.objectContaining({
        releaseUpdateId: secondUpdateId,
        userId,
        watchedAt: null,
      }),
    ]);
  });

  it('hides role-targeted releases from users without a matching role', async () => {
    const targeted = makeRelease({
      published: true,
      targetAllUsers: false,
      roleTargets: [{ roleId: 'role-dsp' } as ReleaseRoleTarget],
    });
    const everyone = makeRelease({
      id: '66666666-6666-4666-8666-666666666666',
      published: true,
      targetAllUsers: true,
      roleTargets: [],
    });
    const { service } = createService({
      releases: [targeted, everyone],
    });

    const visible = await service.listAllForUser(userId, 'role-admin');
    expect(visible.map((release) => release.id)).toEqual([everyone.id]);
  });

  it('rejects specific-role audience without valid role ids', async () => {
    const { service, dataSource } = createService({
      roleRepo: { count: jest.fn().mockResolvedValue(0) },
    });

    await expect(
      service.createManual(
        {
          version: '1.2.3',
          title: 'Release',
          releasedAt: '2026-09-08T00:00:00.000Z',
          targetAllUsers: false,
          roleIds: ['11111111-1111-4111-8111-111111111111'],
          updates: [
            {
              title: 'Better Search',
              summary: 'First',
              category: ReleaseUpdateCategory.ENHANCEMENT,
            },
          ],
        },
        userId,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('admin preview video stream rejects updates without an uploaded video and writes no read receipt', async () => {
    const { service, readRepository } = createService({
      updateRepo: {
        findOne: jest.fn().mockResolvedValue(makeUpdate({ id: firstUpdateId })),
      },
    });

    await expect(
      service.streamVideoForAdmin(firstUpdateId, {} as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(readRepository.save).not.toHaveBeenCalled();
    expect(readRepository.create).not.toHaveBeenCalled();
  });
});
