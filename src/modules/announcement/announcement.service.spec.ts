import { In } from 'typeorm';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Roles } from '@common/constants';
import { AnnouncementService } from './announcement.service';
import {
  Announcement,
  AnnouncementPriority,
} from './entities/announcement.entity';
import {
  AnnouncementTarget,
  AnnouncementTargetType,
} from './entities/announcement-target.entity';
import { AnnouncementReactionEmoji } from './entities/announcement-reaction.entity';
import type { AuthTokenPayload } from '@common/types';

/**
 * A minimal fluent mock for TypeORM's QueryBuilder: every chain method returns
 * the mock itself, and terminal methods (getOne/getMany/getRawMany/getCount/execute)
 * are configurable jest.fn()s.
 */
function makeQueryBuilderMock() {
  const qb: Record<string, jest.Mock> = {};
  const chainMethods = [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'leftJoin',
    'innerJoin',
    'leftJoinAndSelect',
    'orderBy',
    'groupBy',
    'addGroupBy',
    'skip',
    'take',
    'insert',
    'into',
    'values',
    'orUpdate',
    'orIgnore',
    'setParameter',
  ];
  chainMethods.forEach((method) => {
    qb[method] = jest.fn(() => qb);
  });
  qb.getOne = jest.fn();
  qb.getMany = jest.fn().mockResolvedValue([]);
  qb.getRawMany = jest.fn().mockResolvedValue([]);
  qb.getCount = jest.fn().mockResolvedValue(0);
  qb.execute = jest.fn().mockResolvedValue({ raw: [] });
  return qb;
}

function makeAnnouncement(
  overrides: Partial<Announcement> & { targets?: AnnouncementTarget[] } = {},
): Announcement {
  return {
    id: 'ann-1',
    orgId: 'org-1',
    title: 'Title',
    body: 'Body',
    priority: AnnouncementPriority.NORMAL,
    targetAllUsers: false,
    imageFileId: null,
    expiresAt: null,
    requireAcknowledgement: false,
    createdBy: null,
    updatedBy: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    deletedAt: null,
    targets: [],
    ...overrides,
  } as Announcement;
}

function makeTarget(
  targetType: AnnouncementTargetType,
  targetId: string,
): AnnouncementTarget {
  return {
    id: `t-${targetType}-${targetId}`,
    announcementId: 'ann-1',
    targetType,
    targetId,
    createdAt: new Date(),
  } as AnnouncementTarget;
}

const AUTH_USER: AuthTokenPayload = {
  id: 'user-1',
  role_id: 'role-1',
  org_id: 'org-1',
};

const DSP_USER: AuthTokenPayload = {
  ...AUTH_USER,
  role: Roles.DSP,
};

describe('AnnouncementService — mocked repositories', () => {
  let service: AnnouncementService;
  let announcementRepo: {
    createQueryBuilder: jest.Mock;
    softDelete: jest.Mock;
  };
  let announcementQb: ReturnType<typeof makeQueryBuilderMock>;
  let reactionRepo: {
    createQueryBuilder: jest.Mock;
    delete: jest.Mock;
    find: jest.Mock;
  };
  let reactionQb: ReturnType<typeof makeQueryBuilderMock>;
  let readRepo: {
    createQueryBuilder: jest.Mock;
    find: jest.Mock;
    count: jest.Mock;
  };
  let readQb: ReturnType<typeof makeQueryBuilderMock>;
  let commentRepo: Record<string, jest.Mock>;
  let userRepo: Record<string, jest.Mock>;
  let orgUserRepo: { count: jest.Mock; createQueryBuilder: jest.Mock };
  let groupRepo: { count: jest.Mock };
  let groupMemberRepo: { createQueryBuilder: jest.Mock; find: jest.Mock };
  let groupMemberQb: ReturnType<typeof makeQueryBuilderMock>;
  let managerMock: {
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  let dataSource: { transaction: jest.Mock };
  let translationService: {
    resolveViewerLanguage: jest.Mock;
    translateMany: jest.Mock;
    cacheKey: jest.Mock;
  };
  let mediaUploadService: {
    resolveDisplayUrl: jest.Mock;
  };
  let filesService: {
    findOneForOrg: jest.Mock;
  };

  beforeEach(() => {
    announcementQb = makeQueryBuilderMock();
    reactionQb = makeQueryBuilderMock();
    readQb = makeQueryBuilderMock();
    groupMemberQb = makeQueryBuilderMock();
    groupMemberQb.getRawMany.mockResolvedValue([]);

    announcementRepo = {
      createQueryBuilder: jest.fn(() => announcementQb),
      softDelete: jest.fn(),
    };
    reactionRepo = {
      createQueryBuilder: jest.fn(() => reactionQb),
      delete: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };
    readRepo = {
      createQueryBuilder: jest.fn(() => readQb),
      find: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    };
    commentRepo = {
      find: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      createQueryBuilder: jest.fn(() => makeQueryBuilderMock()),
    };
    userRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue({
        id: 'user-1',
        preferredLanguage: 'en',
      }),
    };
    orgUserRepo = {
      count: jest.fn().mockResolvedValue(0),
      createQueryBuilder: jest.fn(() => makeQueryBuilderMock()),
    };
    groupRepo = { count: jest.fn().mockResolvedValue(0) };
    groupMemberRepo = {
      createQueryBuilder: jest.fn(() => groupMemberQb),
      find: jest.fn().mockResolvedValue([]),
    };

    managerMock = {
      create: jest.fn((_entity: unknown, data: unknown) => data),
      save: jest.fn((_entity: unknown, data: unknown) =>
        Promise.resolve(
          Array.isArray(data) ? data : { id: 'ann-1', ...(data as object) },
        ),
      ),
      update: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    dataSource = {
      transaction: jest.fn((cb: (m: typeof managerMock) => unknown) =>
        cb(managerMock),
      ),
    };
    translationService = {
      resolveViewerLanguage: jest.fn().mockReturnValue('en'),
      translateMany: jest.fn().mockResolvedValue(new Map()),
      cacheKey: jest.fn(
        (from: string, to: string, text: string) => `${from}:${to}:${text}`,
      ),
    };
    mediaUploadService = {
      resolveDisplayUrl: jest.fn().mockResolvedValue(null),
    };
    filesService = {
      findOneForOrg: jest.fn(),
    };

    service = new AnnouncementService(
      announcementRepo as never,
      {} as never,
      reactionRepo as never,
      readRepo as never,
      commentRepo as never,
      userRepo as never,
      orgUserRepo as never,
      groupRepo as never,
      groupMemberRepo as never,
      dataSource as never,
      filesService as never,
      { createLinkedFromAnnouncement: jest.fn() } as never,
      translationService as never,
      mediaUploadService as never,
    );
  });

  // ── Targeting / delivery + access control (react & markOpened both gate on it) ──

  describe('delivery + access control (react)', () => {
    it('grants access and reacts when the announcement is org-wide (targetAllUsers)', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({ targetAllUsers: true, targets: [] }),
      );

      await service.react('ann-1', AUTH_USER, AnnouncementReactionEmoji.HEART);

      expect(reactionQb.insert).toHaveBeenCalled();
      expect(reactionQb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          announcementId: 'ann-1',
          userId: 'user-1',
          emoji: AnnouncementReactionEmoji.HEART,
        }),
      );
      expect(reactionQb.orUpdate).toHaveBeenCalled();
      expect(reactionQb.execute).toHaveBeenCalled();
    });

    it('grants access via a direct USER target', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: false,
          targets: [makeTarget(AnnouncementTargetType.USER, 'user-1')],
        }),
      );

      await expect(
        service.react('ann-1', AUTH_USER, AnnouncementReactionEmoji.THUMBS_UP),
      ).resolves.toBeDefined();
      expect(reactionQb.execute).toHaveBeenCalled();
    });

    it('grants access via a ROLE target matching the recipient role', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: false,
          targets: [makeTarget(AnnouncementTargetType.ROLE, 'role-1')],
        }),
      );

      await expect(
        service.react('ann-1', AUTH_USER, AnnouncementReactionEmoji.CLAP),
      ).resolves.toBeDefined();
      expect(reactionQb.execute).toHaveBeenCalled();
    });

    it('grants access via a GROUP target, scoping membership lookup to the announcement org', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: false,
          targets: [makeTarget(AnnouncementTargetType.GROUP, 'group-9')],
        }),
      );
      groupMemberQb.getRawMany.mockResolvedValue([{ groupId: 'group-9' }]);

      await expect(
        service.react('ann-1', AUTH_USER, AnnouncementReactionEmoji.LAUGH),
      ).resolves.toBeDefined();

      // Regression guard for the org-scoping fix: group membership must be
      // filtered by the announcement's org, not looked up unscoped.
      expect(groupMemberQb.innerJoin).toHaveBeenCalledWith('gm.group', 'g');
      expect(groupMemberQb.andWhere).toHaveBeenCalledWith('g.orgId = :orgId', {
        orgId: 'org-1',
      });
      expect(reactionQb.execute).toHaveBeenCalled();
    });

    it('denies access (403) when the user is not targeted by any collection', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: false,
          targets: [
            makeTarget(AnnouncementTargetType.USER, 'someone-else'),
            makeTarget(AnnouncementTargetType.ROLE, 'other-role'),
            makeTarget(AnnouncementTargetType.GROUP, 'group-x'),
          ],
        }),
      );
      groupMemberQb.getRawMany.mockResolvedValue([]);

      await expect(
        service.react('ann-1', AUTH_USER, AnnouncementReactionEmoji.SAD),
      ).rejects.toThrow(ForbiddenException);
      expect(reactionQb.execute).not.toHaveBeenCalled();
    });
  });

  describe('mark opened — first-open persistence & idempotency', () => {
    it('persists the first open with an upsert-safe insert', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({ targetAllUsers: true }),
      );

      await service.markOpened('ann-1', AUTH_USER);

      expect(readQb.insert).toHaveBeenCalled();
      expect(readQb.values).toHaveBeenCalledWith(
        expect.objectContaining({ announcementId: 'ann-1', userId: 'user-1' }),
      );
      expect(readQb.orIgnore).toHaveBeenCalled();
      expect(readQb.execute).toHaveBeenCalledTimes(1);
    });

    it('is idempotent under duplicate concurrent open requests (ON CONFLICT DO NOTHING)', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({ targetAllUsers: true }),
      );

      await Promise.all([
        service.markOpened('ann-1', AUTH_USER),
        service.markOpened('ann-1', AUTH_USER),
      ]);

      // Both calls attempt the upsert-style insert; ON CONFLICT DO NOTHING (orIgnore)
      // is what makes concurrent duplicates safe instead of throwing a unique violation.
      expect(readQb.execute).toHaveBeenCalledTimes(2);
      expect(readQb.orIgnore).toHaveBeenCalledTimes(2);
    });

    it('denies marking opened (403) when the user is not targeted', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: false,
          targets: [makeTarget(AnnouncementTargetType.USER, 'someone-else')],
        }),
      );

      await expect(service.markOpened('ann-1', AUTH_USER)).rejects.toThrow(
        ForbiddenException,
      );
      expect(readQb.execute).not.toHaveBeenCalled();
    });
  });

  // ── Org scoping at write time (create/update) ──

  describe('write-time org scoping for USER/GROUP targets', () => {
    it('rejects create() when a userId target does not belong to the org', async () => {
      orgUserRepo.count.mockResolvedValue(0); // none of the requested userIds matched

      await expect(
        service.create(
          {
            title: 'T',
            body: 'B',
            userIds: ['foreign-user'],
          },
          AUTH_USER,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('rejects create() when a groupId target does not belong to the org', async () => {
      groupRepo.count.mockResolvedValue(0);

      await expect(
        service.create(
          {
            title: 'T',
            body: 'B',
            groupIds: ['foreign-group'],
          },
          AUTH_USER,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('allows create() when USER/GROUP targets belong to the org', async () => {
      orgUserRepo.count.mockResolvedValue(1);
      groupRepo.count.mockResolvedValue(1);

      await expect(
        service.create(
          {
            title: 'T',
            body: 'B',
            userIds: ['u1'],
            groupIds: ['g1'],
          },
          AUTH_USER,
        ),
      ).resolves.toBeDefined();
      expect(dataSource.transaction).toHaveBeenCalled();
    });
  });

  // ── Partial PATCH must merge, not silently wipe, omitted target collections ──

  describe('update() — partial audience PATCH merges omitted collections', () => {
    it('preserves existing USER targets when only roleIds is patched', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: false,
          targets: [
            makeTarget(AnnouncementTargetType.USER, 'u1'),
            makeTarget(AnnouncementTargetType.ROLE, 'old-role'),
          ],
        }),
      );
      orgUserRepo.count.mockResolvedValue(1);
      groupRepo.count.mockResolvedValue(1);

      await service.update(
        'ann-1',
        'org-1',
        { roleIds: ['new-role'] },
        AUTH_USER,
      );

      // Only ROLE rows should be deleted/replaced — USER rows must be left alone.
      expect(managerMock.delete).toHaveBeenCalledWith(AnnouncementTarget, {
        announcementId: 'ann-1',
        targetType: In([AnnouncementTargetType.ROLE]),
      });
      expect(managerMock.delete).not.toHaveBeenCalledWith(
        AnnouncementTarget,
        expect.objectContaining({
          targetType: In([AnnouncementTargetType.USER]),
        }),
      );
      expect(managerMock.save).toHaveBeenCalledWith(
        AnnouncementTarget,
        expect.arrayContaining([
          expect.objectContaining({
            targetType: AnnouncementTargetType.ROLE,
            targetId: 'new-role',
          }),
        ]),
      );
      // The USER target must never be part of the inserted rows for this request.
      const savedRows = managerMock.save.mock.calls.find(
        ([entity]) => entity === AnnouncementTarget,
      )?.[1];
      expect(savedRows).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ targetType: AnnouncementTargetType.USER }),
        ]),
      );
    });

    it('does not delete/rebuild any targets when the PATCH has no targeting fields', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: false,
          targets: [makeTarget(AnnouncementTargetType.USER, 'u1')],
        }),
      );

      await service.update('ann-1', 'org-1', { title: 'New title' }, AUTH_USER);

      expect(managerMock.delete).not.toHaveBeenCalled();
      expect(managerMock.save).not.toHaveBeenCalled();
    });

    it('rejects a PATCH that would leave the audience empty (validated against the merged state)', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({ targetAllUsers: false, targets: [] }),
      );

      await expect(
        service.update('ann-1', 'org-1', { userIds: [] }, AUTH_USER),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects update() when a patched userId target does not belong to the org', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: false,
          targets: [makeTarget(AnnouncementTargetType.USER, 'u1')],
        }),
      );
      orgUserRepo.count.mockResolvedValue(0);

      await expect(
        service.update(
          'ann-1',
          'org-1',
          { userIds: ['foreign-user'] },
          AUTH_USER,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('wipes all targets when switching to targetAllUsers', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: false,
          targets: [makeTarget(AnnouncementTargetType.USER, 'u1')],
        }),
      );

      await service.update(
        'ann-1',
        'org-1',
        { targetAllUsers: true },
        AUTH_USER,
      );

      expect(managerMock.delete).toHaveBeenCalledWith(AnnouncementTarget, {
        announcementId: 'ann-1',
      });
      expect(managerMock.save).not.toHaveBeenCalledWith(
        AnnouncementTarget,
        expect.anything(),
      );
    });
  });

  describe('listForMe localization', () => {
    it('skips translation when the viewer language is English', async () => {
      announcementQb.getMany.mockResolvedValue([
        makeAnnouncement({
          title: 'Upcoming Holiday',
          body: 'There will be holiday',
        }),
      ]);

      const result = await service.listForMe(AUTH_USER);

      expect(translationService.translateMany).not.toHaveBeenCalled();
      expect(result.data[0].title).toBe('Upcoming Holiday');
      expect(result.data[0].body).toBe('There will be holiday');
    });

    it('translates title and body for a Spanish viewer using the Translate API', async () => {
      announcementQb.getMany.mockResolvedValue([
        makeAnnouncement({
          title: 'Upcoming Holiday',
          body: 'There will be holiday',
        }),
      ]);
      translationService.resolveViewerLanguage.mockReturnValue('es');
      translationService.translateMany.mockResolvedValue(
        new Map([
          ['en:es:Upcoming Holiday', 'Próximo feriado'],
          ['en:es:There will be holiday', 'Habrá un feriado'],
        ]),
      );

      const result = await service.listForMe(AUTH_USER);

      expect(translationService.translateMany).toHaveBeenCalled();
      expect(result.data[0].title).toBe('Próximo feriado');
      expect(result.data[0].body).toBe('Habrá un feriado');
    });

    it('omits creator, targets, and reactor identities from the end-user feed', async () => {
      announcementQb.getMany.mockResolvedValue([
        makeAnnouncement({
          createdBy: 'admin-9',
          creator: {
            id: 'admin-9',
            firstName: 'Ada',
            lastName: 'Admin',
          } as never,
          targets: [makeTarget(AnnouncementTargetType.USER, 'user-2')],
        }),
      ]);
      reactionRepo.find.mockResolvedValue([
        {
          announcementId: 'ann-1',
          userId: 'user-1',
          emoji: AnnouncementReactionEmoji.HEART,
        },
      ]);
      reactionQb.getRawMany.mockResolvedValue([
        { announcementId: 'ann-1', emoji: 'HEART', count: '3' },
      ]);

      const result = await service.listForMe(AUTH_USER);
      const row = result.data[0];

      expect(row).not.toHaveProperty('createdBy');
      expect(row).not.toHaveProperty('creator');
      expect(row).not.toHaveProperty('updatedBy');
      expect(row).not.toHaveProperty('targets');
      expect(row.myReaction).toBe(AnnouncementReactionEmoji.HEART);
      expect(row.reactionBreakdown).toEqual([{ emoji: 'HEART', count: 3 }]);
      expect(JSON.stringify(row)).not.toContain('user-2');
      expect(JSON.stringify(row)).not.toContain('admin-9');
    });

    it('includes imageUrl when the announcement has a hero image file', async () => {
      filesService.findOneForOrg.mockResolvedValue({
        relatedEntityType: 'SYSTEM',
        mimeType: 'image/png',
        storagePath: 'files/org-1/system/hero.png',
        originalFilename: 'hero.png',
      });
      mediaUploadService.resolveDisplayUrl.mockResolvedValue(
        'https://s3.example/hero.png?signed',
      );
      announcementQb.getMany.mockResolvedValue([
        makeAnnouncement({ imageFileId: 'file-hero-1' }),
      ]);

      const result = await service.listForMe(AUTH_USER);

      expect(result.data[0].imageUrl).toBe(
        'https://s3.example/hero.png?signed',
      );
      expect(filesService.findOneForOrg).toHaveBeenCalledWith(
        'file-hero-1',
        'org-1',
      );
    });
  });

  describe('listComments anonymity', () => {
    it('strips author identity for end users', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({ targetAllUsers: true, targets: [] }),
      );
      commentRepo.find.mockResolvedValue([
        {
          id: 'c-1',
          announcementId: 'ann-1',
          authorId: 'admin-9',
          author: { id: 'admin-9', firstName: 'Ada', lastName: 'Admin' },
          body: 'Please RSVP',
          createdAt: new Date('2026-01-02T00:00:00Z'),
          updatedAt: new Date('2026-01-02T00:00:00Z'),
        },
      ]);

      const result = await service.listComments('ann-1', AUTH_USER);

      expect(commentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ relations: [] }),
      );
      expect(result.data[0]).toEqual(
        expect.objectContaining({
          id: 'c-1',
          announcementId: 'ann-1',
          body: 'Please RSVP',
        }),
      );
      expect(result.data[0]).not.toHaveProperty('author');
      expect(result.data[0]).not.toHaveProperty('authorId');
    });

    it('keeps author identity for admins', async () => {
      announcementQb.getOne.mockResolvedValue(makeAnnouncement());
      commentRepo.find.mockResolvedValue([
        {
          id: 'c-1',
          announcementId: 'ann-1',
          authorId: 'admin-9',
          author: { id: 'admin-9', firstName: 'Ada', lastName: 'Admin' },
          body: 'Please RSVP',
          createdAt: new Date('2026-01-02T00:00:00Z'),
          updatedAt: new Date('2026-01-02T00:00:00Z'),
        },
      ]);

      const result = await service.listComments('ann-1', {
        ...AUTH_USER,
        role: 'ADMIN',
      });

      expect(commentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ relations: ['author'] }),
      );
      expect(result.data[0].authorId).toBe('admin-9');
      expect(result.data[0].author).toEqual(
        expect.objectContaining({ firstName: 'Ada', lastName: 'Admin' }),
      );
    });
  });

  describe('getReactionLists', () => {
    it('groups named reactors by emoji for admin/superadmin', async () => {
      announcementQb.getOne.mockResolvedValue(makeAnnouncement());
      reactionRepo.find.mockResolvedValue([
        {
          announcementId: 'ann-1',
          userId: 'user-2',
          emoji: AnnouncementReactionEmoji.HEART,
          updatedAt: new Date('2026-01-03T00:00:00Z'),
          createdAt: new Date('2026-01-02T00:00:00Z'),
        },
        {
          announcementId: 'ann-1',
          userId: 'user-3',
          emoji: AnnouncementReactionEmoji.HEART,
          updatedAt: new Date('2026-01-04T00:00:00Z'),
          createdAt: new Date('2026-01-04T00:00:00Z'),
        },
        {
          announcementId: 'ann-1',
          userId: 'user-4',
          emoji: AnnouncementReactionEmoji.CLAP,
          updatedAt: new Date('2026-01-05T00:00:00Z'),
          createdAt: new Date('2026-01-05T00:00:00Z'),
        },
      ]);
      userRepo.find.mockResolvedValue([
        {
          id: 'user-2',
          firstName: 'Pat',
          lastName: 'Lee',
          email: 'pat@example.com',
        },
        {
          id: 'user-3',
          firstName: 'Sam',
          lastName: 'Ng',
          email: 'sam@example.com',
        },
        {
          id: 'user-4',
          firstName: 'Alex',
          lastName: 'Kim',
          email: 'alex@example.com',
        },
      ]);

      const result = await service.getReactionLists('ann-1', 'org-1');
      const heart = result.data.groups.find(
        (g: { emoji: AnnouncementReactionEmoji }) =>
          g.emoji === AnnouncementReactionEmoji.HEART,
      );
      const clap = result.data.groups.find(
        (g: { emoji: AnnouncementReactionEmoji }) =>
          g.emoji === AnnouncementReactionEmoji.CLAP,
      );

      expect(heart.count).toBe(2);
      expect(heart.users.map((u: { id: string }) => u.id)).toEqual([
        'user-2',
        'user-3',
      ]);
      expect(clap.count).toBe(1);
      expect(clap.users[0]).toEqual(
        expect.objectContaining({
          id: 'user-4',
          firstName: 'Alex',
          email: 'alex@example.com',
        }),
      );
    });
  });

  describe('getEngagement', () => {
    beforeEach(() => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targets: [makeTarget(AnnouncementTargetType.USER, 'u-open-no-react')],
        }),
      );
      orgUserRepo.createQueryBuilder = jest.fn(() => {
        const qb = makeQueryBuilderMock();
        qb.getRawMany.mockResolvedValue([
          { id: 'u-open-no-react' },
          { id: 'u-heart' },
          { id: 'u-not-opened' },
        ]);
        return qb;
      });
      readRepo.find.mockResolvedValue([
        { userId: 'u-open-no-react', openedAt: new Date('2026-01-02') },
        { userId: 'u-heart', openedAt: new Date('2026-01-02') },
      ]);
      reactionRepo.find.mockResolvedValue([
        { userId: 'u-heart', emoji: AnnouncementReactionEmoji.HEART },
      ]);
      userRepo.find.mockResolvedValue([
        {
          id: 'u-not-opened',
          firstName: 'Not',
          lastName: 'Opened',
          email: 'not@example.com',
        },
        {
          id: 'u-open-no-react',
          firstName: 'Open',
          lastName: 'Silent',
          email: 'silent@example.com',
        },
        {
          id: 'u-heart',
          firstName: 'Heart',
          lastName: 'User',
          email: 'heart@example.com',
        },
      ]);
    });

    it('returns not-opened, no-response, and reaction user buckets', async () => {
      const result = await service.getEngagement('ann-1', 'org-1');

      expect(result.data.targetedCount).toBe(3);
      expect(result.data.notOpened).toHaveLength(1);
      expect(result.data.notOpened[0].email).toBe('not@example.com');
      expect(result.data.noResponse).toHaveLength(1);
      expect(result.data.noResponse[0].email).toBe('silent@example.com');
      expect(result.data.reactions).toEqual([
        expect.objectContaining({
          emoji: AnnouncementReactionEmoji.HEART,
          count: 1,
          users: [expect.objectContaining({ email: 'heart@example.com' })],
        }),
      ]);
    });
  });

  describe('getDashboardSummary', () => {
    it('returns engagement counts for recent active announcements', async () => {
      announcementQb.getMany.mockResolvedValue([
        makeAnnouncement({
          id: 'ann-1',
          title: 'Lunch announcement',
          targets: [makeTarget(AnnouncementTargetType.USER, 'u1')],
        }),
      ]);
      orgUserRepo.createQueryBuilder = jest.fn(() => {
        const qb = makeQueryBuilderMock();
        qb.getRawMany.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);
        return qb;
      });
      readRepo.find.mockResolvedValue([
        { announcementId: 'ann-1', userId: 'u1' },
      ]);
      reactionRepo.find.mockResolvedValue([
        {
          announcementId: 'ann-1',
          userId: 'u1',
          emoji: AnnouncementReactionEmoji.HEART,
        },
      ]);

      const result = await service.getDashboardSummary('org-1', 5);

      expect(result.data.rows).toEqual([
        expect.objectContaining({
          id: 'ann-1',
          title: 'Lunch announcement',
          targetedCount: 2,
          notOpenedCount: 1,
          noResponseCount: 0,
          reactionBreakdown: [
            { emoji: AnnouncementReactionEmoji.HEART, count: 1 },
          ],
        }),
      ]);
    });
  });

  describe('require acknowledgement', () => {
    it('rejects pending-ack list for non-DSP users', async () => {
      await expect(
        service.listPendingAcknowledgementsForMe({
          ...AUTH_USER,
          role: Roles.ADMIN,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('returns only require-ack announcements without acknowledgement', async () => {
      announcementQb.getMany.mockResolvedValue([
        makeAnnouncement({
          id: 'ann-ack',
          title: 'Must ack',
          requireAcknowledgement: true,
        }),
        makeAnnouncement({
          id: 'ann-normal',
          title: 'Optional',
          requireAcknowledgement: false,
        }),
        makeAnnouncement({
          id: 'ann-done',
          title: 'Already acked',
          requireAcknowledgement: true,
        }),
      ]);
      readRepo.find.mockResolvedValue([
        {
          announcementId: 'ann-done',
          userId: 'user-1',
          openedAt: new Date('2026-01-02'),
          acknowledgedAt: new Date('2026-01-02'),
        },
      ]);

      const result = await service.listPendingAcknowledgementsForMe(DSP_USER);

      expect(result.data).toEqual([
        expect.objectContaining({
          id: 'ann-ack',
          title: 'Must ack',
        }),
      ]);
    });

    it('returns success with an empty list and message when none are pending', async () => {
      announcementQb.getMany.mockResolvedValue([
        makeAnnouncement({
          id: 'ann-normal',
          requireAcknowledgement: false,
        }),
      ]);
      readRepo.find.mockResolvedValue([]);

      const result = await service.listPendingAcknowledgementsForMe(DSP_USER);

      expect(result.data).toEqual([]);
      expect(result.message).toBe('No announcements require acknowledgement');
    });

    it('persists acknowledgement with upsert and rejects non-require-ack items', async () => {
      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({
          targetAllUsers: true,
          requireAcknowledgement: true,
        }),
      );

      await service.acknowledge('ann-1', DSP_USER);

      expect(readQb.insert).toHaveBeenCalled();
      expect(readQb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          announcementId: 'ann-1',
          userId: 'user-1',
          acknowledgedAt: expect.any(Date),
          openedAt: expect.any(Date),
        }),
      );
      expect(readQb.orUpdate).toHaveBeenCalledWith(
        ['acknowledged_at', 'opened_at'],
        ['announcement_id', 'user_id'],
      );
      expect(readQb.execute).toHaveBeenCalled();

      announcementQb.getOne.mockResolvedValue(
        makeAnnouncement({ requireAcknowledgement: false }),
      );

      await expect(service.acknowledge('ann-1', DSP_USER)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects acknowledge for non-DSP users', async () => {
      await expect(
        service.acknowledge('ann-1', { ...AUTH_USER, role: Roles.ADMIN }),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
