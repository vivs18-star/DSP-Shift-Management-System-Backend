import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FilesService } from '@modules/files/files.service';
import { MediaUploadService } from '@shared/storage';
import {
  TrainingContent,
  TrainingContentCategory,
  TrainingContentStatus,
  TrainingContentType,
} from './entities/training-content.entity';
import { TrainingHubService } from './training-hub.service';

const ORG = '11111111-1111-1111-1111-111111111111';
const USER_ID = '22222222-2222-2222-2222-222222222222';
const CONTENT_ID = '33333333-3333-3333-3333-333333333333';
const FILE_ID = '44444444-4444-4444-4444-444444444444';

function makeContent(
  overrides: Partial<TrainingContent> = {},
): TrainingContent {
  return {
    id: CONTENT_ID,
    orgId: ORG,
    contentType: TrainingContentType.VIDEO,
    category: TrainingContentCategory.PLATFORM_BASICS,
    title: 'Intro Video',
    shortDescription: 'Learn the basics',
    audienceRoles: ['DSP'],
    ownerName: 'Training Team',
    keywords: ['intro'],
    status: TrainingContentStatus.PUBLISHED,
    durationSeconds: 120,
    launchPath: null,
    assetFileId: FILE_ID,
    captionFileId: null,
    externalUrl: null,
    allowDownload: true,
    publishedAt: new Date('2026-01-01T00:00:00.000Z'),
    contentUpdatedAt: new Date('2026-01-02T00:00:00.000Z'),
    createdBy: USER_ID,
    updatedBy: USER_ID,
    publishedBy: USER_ID,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    creator: null,
    updater: null,
    publisher: null,
    organization: null as never,
    ...overrides,
  };
}

function adminUser(): AuthTokenPayload {
  return {
    id: USER_ID,
    org_id: ORG,
    role: Roles.ADMIN,
  };
}

function dspUser(): AuthTokenPayload {
  return {
    id: USER_ID,
    org_id: ORG,
    role: Roles.DSP,
  };
}

describe('TrainingHubService', () => {
  const contentRepo = {
    create: jest.fn((v: Partial<TrainingContent>) => v),
    save: jest.fn((v: Partial<TrainingContent>) =>
      Promise.resolve({ ...v, id: v.id ?? CONTENT_ID }),
    ),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const filesService = {
    findOneForOrg: jest.fn(),
    saveUploadedFilesFromMulter: jest.fn(),
  };
  const mediaUpload = {
    resolveDisplayUrl: jest
      .fn()
      .mockResolvedValue('https://signed.example/video.mp4'),
  };

  let service: TrainingHubService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new TrainingHubService(
      contentRepo as never,
      filesService as unknown as FilesService,
      mediaUpload as unknown as MediaUploadService,
    );
  });

  function mockLearnerQb(rows: TrainingContent[], total = rows.length) {
    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([rows, total]),
      getMany: jest.fn().mockResolvedValue(rows),
      getOne: jest.fn().mockResolvedValue(rows[0] ?? null),
    };
    contentRepo.createQueryBuilder.mockReturnValue(qb);
    return qb;
  }

  /** Stable view of the predicates a query builder mock was given. */
  function predicates(qb: ReturnType<typeof mockLearnerQb>) {
    return [
      ...qb.where.mock.calls.map((c: unknown[]) => c[0]),
      ...qb.andWhere.mock.calls
        .map((c: unknown[]) => c[0])
        .filter((p: unknown) => typeof p === 'string' && p !== 'tc.id = :id'),
    ];
  }

  function mockVideoFile() {
    filesService.findOneForOrg.mockResolvedValue({
      id: FILE_ID,
      relatedEntityType: FileRelatedEntityType.TRAINING_CONTENT,
      relatedEntityId: CONTENT_ID,
      storagePath: 'training/org/content/file.mp4',
      originalFilename: 'Test.mp4',
      mimeType: 'video/mp4',
    });
  }

  it('excludes draft and archived from learner list', async () => {
    const published = makeContent();
    mockLearnerQb([published]);

    const result = await service.listForMe({}, dspUser());
    expect(result.data.items).toHaveLength(1);
    expect(result.data.items[0].status).toBe(TrainingContentStatus.PUBLISHED);

    const qb = contentRepo.createQueryBuilder.mock.results[0].value;
    expect(qb.andWhere).toHaveBeenCalledWith(
      'tc.status = :status',
      expect.objectContaining({ status: TrainingContentStatus.PUBLISHED }),
    );
  });

  it('hides unpublished content from learner detail', async () => {
    mockLearnerQb([makeContent({ status: TrainingContentStatus.DRAFT })]);
    await expect(
      service.getForMe(CONTENT_ID, dspUser()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('hides content when audience does not match learner role', async () => {
    mockLearnerQb([makeContent({ audienceRoles: ['ADMIN'] })]);
    await expect(
      service.getForMe(CONTENT_ID, dspUser()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns 404 for learner detail and media when the catalog query finds nothing', async () => {
    mockLearnerQb([]);
    await expect(
      service.getForMe(CONTENT_ID, dspUser()),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getMediaForMe(CONTENT_ID, dspUser()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('serves detail and media for every item the learner catalog lists (#1299)', async () => {
    // QA's published "Test" video on Rever Grand: uploaded asset, open audience.
    const testVideo = makeContent({ title: 'Test', audienceRoles: [] });
    mockVideoFile();

    const listQb = mockLearnerQb([testVideo]);
    const list = await service.listForMe({}, dspUser());
    expect(list.data.items.map((i) => i.id)).toEqual([CONTENT_ID]);
    const listPredicates = predicates(listQb);

    const detailQb = mockLearnerQb([testVideo]);
    const detail = await service.getForMe(CONTENT_ID, dspUser());
    expect(detail.data.id).toBe(CONTENT_ID);
    expect(detail.data.mediaUrl).toBe('https://signed.example/video.mp4');
    expect(detailQb.andWhere).toHaveBeenCalledWith('tc.id = :id', {
      id: CONTENT_ID,
    });
    expect(predicates(detailQb)).toEqual(listPredicates);

    const mediaQb = mockLearnerQb([testVideo]);
    const media = await service.getMediaForMe(CONTENT_ID, dspUser());
    expect(media.data.url).toBe('https://signed.example/video.mp4');
    expect(media.data.mimeType).toBe('video/mp4');
    expect(predicates(mediaQb)).toEqual(listPredicates);

    // The learner paths no longer use a separate lookup with its own rules.
    expect(contentRepo.findOne).not.toHaveBeenCalled();
  });

  it('returns signed media for published content without exposing storage keys', async () => {
    mockLearnerQb([makeContent()]);
    filesService.findOneForOrg.mockResolvedValue({
      id: FILE_ID,
      relatedEntityType: FileRelatedEntityType.TRAINING_CONTENT,
      relatedEntityId: CONTENT_ID,
      storagePath: 'training/org/content/file.mp4',
      originalFilename: 'Intro.mp4',
      mimeType: 'video/mp4',
    });

    const result = await service.getMediaForMe(CONTENT_ID, dspUser());
    expect(result.data.url).toBe('https://signed.example/video.mp4');
    expect(JSON.stringify(result.data)).not.toContain('storagePath');
    expect(JSON.stringify(result.data)).not.toContain('training/org');
  });

  it('rejects learner media for draft and archived content', async () => {
    for (const status of [
      TrainingContentStatus.DRAFT,
      TrainingContentStatus.ARCHIVED,
    ]) {
      mockLearnerQb([makeContent({ status })]);
      await expect(
        service.getMediaForMe(CONTENT_ID, dspUser()),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.getForMe(CONTENT_ID, dspUser()),
      ).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('returns admin preview media for draft content without publishing', async () => {
    const draft = makeContent({
      status: TrainingContentStatus.DRAFT,
      publishedAt: null,
      publishedBy: null,
    });
    contentRepo.findOne.mockResolvedValue(draft);
    filesService.findOneForOrg.mockResolvedValue({
      id: FILE_ID,
      relatedEntityType: FileRelatedEntityType.TRAINING_CONTENT,
      relatedEntityId: CONTENT_ID,
      storagePath: 'training/org/content/file.mp4',
      originalFilename: 'Intro.mp4',
      mimeType: 'video/mp4',
    });

    const result = await service.getPreviewMedia(CONTENT_ID, adminUser());
    expect(result.data.url).toBe('https://signed.example/video.mp4');
    expect(result.data.allowDownload).toBe(true);
    expect(JSON.stringify(result.data)).not.toContain('training/org');
    expect(contentRepo.save).not.toHaveBeenCalled();
    expect(draft.status).toBe(TrainingContentStatus.DRAFT);
    expect(draft.publishedAt).toBeNull();
    expect(draft.publishedBy).toBeNull();
  });

  it('rejects publish for video without asset or external URL', async () => {
    contentRepo.findOne.mockResolvedValue(
      makeContent({
        status: TrainingContentStatus.DRAFT,
        assetFileId: null,
        externalUrl: null,
      }),
    );
    await expect(
      service.publish(CONTENT_ID, adminUser()),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('publishes and archives with audit fields', async () => {
    const draft = makeContent({
      status: TrainingContentStatus.DRAFT,
      assetFileId: FILE_ID,
      publishedAt: null,
      publishedBy: null,
    });
    contentRepo.findOne
      .mockResolvedValueOnce(draft)
      .mockResolvedValueOnce({
        ...draft,
        status: TrainingContentStatus.PUBLISHED,
        publishedBy: USER_ID,
      })
      .mockResolvedValueOnce({
        ...draft,
        status: TrainingContentStatus.PUBLISHED,
      })
      .mockResolvedValueOnce({
        ...draft,
        status: TrainingContentStatus.ARCHIVED,
      });

    const published = await service.publish(CONTENT_ID, adminUser());
    expect(contentRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        status: TrainingContentStatus.PUBLISHED,
        publishedBy: USER_ID,
      }),
    );
    expect(published.data.status).toBe(TrainingContentStatus.PUBLISHED);

    await service.archive(CONTENT_ID, adminUser());
    expect(contentRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        status: TrainingContentStatus.ARCHIVED,
      }),
    );
  });

  it('upload replace updates asset_file_id and content_updated_at', async () => {
    contentRepo.findOne.mockResolvedValue(
      makeContent({ status: TrainingContentStatus.DRAFT, assetFileId: null }),
    );
    filesService.saveUploadedFilesFromMulter.mockResolvedValue({
      saved: [{ id: FILE_ID }],
    });
    contentRepo.findOne
      .mockResolvedValueOnce(
        makeContent({ status: TrainingContentStatus.DRAFT, assetFileId: null }),
      )
      .mockResolvedValueOnce(
        makeContent({
          status: TrainingContentStatus.DRAFT,
          assetFileId: FILE_ID,
        }),
      );

    const result = await service.uploadAsset(CONTENT_ID, adminUser(), {
      originalname: 'intro.mp4',
      mimetype: 'video/mp4',
    } as Express.Multer.File);

    expect(filesService.saveUploadedFilesFromMulter).toHaveBeenCalledWith(
      expect.objectContaining({
        relatedEntityType: FileRelatedEntityType.TRAINING_CONTENT,
        relatedEntityId: CONTENT_ID,
        profile: 'trainingVideo',
      }),
    );
    expect(contentRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        assetFileId: FILE_ID,
        contentUpdatedAt: expect.any(Date),
      }),
    );
    expect(result.data.assetFileId).toBe(FILE_ID);
  });
});
