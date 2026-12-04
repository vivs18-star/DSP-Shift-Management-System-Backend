import { BadRequestException } from '@nestjs/common';
import { FormTemplateService } from './form-template.service';
import {
  FormTemplate,
  FormTemplateStatus,
  FormTemplateTargetAudience,
  FormTemplateType,
} from './entities/form-template.entity';
import {
  FormTemplateVersion,
  FormTemplateVersionStatus,
} from './entities/form-template-version.entity';

const ORG = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const USER = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const TEMPLATE_ID = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';

function makeVersion(
  id: string,
  version: number,
  status: FormTemplateVersionStatus,
  fieldType = 'text',
): FormTemplateVersion {
  return {
    id,
    templateId: TEMPLATE_ID,
    version,
    status,
    notes: null,
    schema: {
      fields: [
        {
          id: 'f1',
          type: fieldType,
          label: 'Name',
          required: false,
          order: 0,
        },
      ],
    },
    targetAudience: FormTemplateTargetAudience.USER_ROLES,
    targetAllEntities: true,
    targetEntityIds: [],
    userRoles: [],
    publishedAt: null,
    publishedById: null,
  } as unknown as FormTemplateVersion;
}

describe('FormTemplateService versioning', () => {
  let template: FormTemplate;
  let versions: FormTemplateVersion[];
  let service: FormTemplateService;
  const versionRepo = {
    findOne: jest.fn(),
    delete: jest.fn(),
  };
  const templateRepo = {
    findOne: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const eventEmitter = { emit: jest.fn() };

  const em = {
    findOne: jest.fn(
      (entity: unknown, opts: { where: Record<string, unknown> }) => {
        if (entity === FormTemplate) return Promise.resolve(template);
        const where = opts.where;
        return Promise.resolve(
          versions.find(
            (v) =>
              v.templateId === where.templateId &&
              (where.version === undefined || v.version === where.version) &&
              (where.status === undefined || v.status === where.status),
          ) ?? null,
        );
      },
    ),
    find: jest.fn(
      (_entity: unknown, opts: { where: Record<string, unknown> }) =>
        Promise.resolve(
          versions.filter(
            (v) =>
              v.templateId === opts.where.templateId &&
              v.status === opts.where.status,
          ),
        ),
    ),
    save: jest.fn((row: unknown) => Promise.resolve(row)),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    template = {
      id: TEMPLATE_ID,
      orgId: ORG,
      name: 'Plan',
      templateType: FormTemplateType.EMERGENCY_PLAN,
      status: FormTemplateStatus.PUBLISHED,
      currentVersion: 2,
      draftSchema: null,
      targetAudience: FormTemplateTargetAudience.USER_ROLES,
      targetAllEntities: true,
      targetEntityIds: [],
      userRoles: [],
    } as unknown as FormTemplate;
    versions = [];
    templateRepo.findOne.mockImplementation(() => Promise.resolve(template));
    templateRepo.manager.transaction.mockImplementation(
      (cb: (m: typeof em) => unknown) => cb(em),
    );
    service = new FormTemplateService(
      templateRepo as never,
      versionRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      eventEmitter as never,
    );
  });

  it('publishing a draft retires every other published version and stores trimmed notes', async () => {
    const stale = makeVersion('v1', 1, FormTemplateVersionStatus.PUBLISHED);
    const current = makeVersion('v2', 2, FormTemplateVersionStatus.PUBLISHED);
    const draft = makeVersion('v3', 3, FormTemplateVersionStatus.DRAFT);
    versions = [stale, current, draft];

    await service.publishVersion(ORG, USER, TEMPLATE_ID, 3, '  New labels  ');

    expect(draft.status).toBe(FormTemplateVersionStatus.PUBLISHED);
    expect(draft.notes).toBe('New labels');
    expect(draft.publishedById).toBe(USER);
    expect(stale.status).toBe(FormTemplateVersionStatus.RETIRED);
    expect(current.status).toBe(FormTemplateVersionStatus.RETIRED);
    expect(
      versions.filter((v) => v.status === FormTemplateVersionStatus.PUBLISHED),
    ).toHaveLength(1);
    expect(template.currentVersion).toBe(3);
  });

  it('rejects publishing a draft with an unsupported field type', async () => {
    const current = makeVersion('v2', 2, FormTemplateVersionStatus.PUBLISHED);
    const draft = makeVersion(
      'v3',
      3,
      FormTemplateVersionStatus.DRAFT,
      'rating',
    );
    versions = [current, draft];

    await expect(
      service.publishVersion(ORG, USER, TEMPLATE_ID, 3),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(current.status).toBe(FormTemplateVersionStatus.PUBLISHED);
    expect(draft.status).toBe(FormTemplateVersionStatus.DRAFT);
  });

  it('returns a snapshot flagging unsupported fields', async () => {
    const row = makeVersion(
      'v2',
      2,
      FormTemplateVersionStatus.PUBLISHED,
      'rating',
    );
    versionRepo.findOne.mockResolvedValue(row);

    const res = (await service.getVersionSnapshot(ORG, TEMPLATE_ID, 2)) as {
      data: {
        isCurrent: boolean;
        schema: { fields: Array<{ supported: boolean }> };
        unsupportedFields: unknown[];
      };
    };

    expect(res.data.isCurrent).toBe(true);
    expect(res.data.schema.fields[0].supported).toBe(false);
    expect(res.data.unsupportedFields).toHaveLength(1);
  });

  it('discards only draft versions', async () => {
    versionRepo.findOne.mockResolvedValueOnce(
      makeVersion('v3', 3, FormTemplateVersionStatus.DRAFT),
    );
    await service.discardDraftVersion(ORG, TEMPLATE_ID, 3);
    expect(versionRepo.delete).toHaveBeenCalledWith({ id: 'v3' });

    versionRepo.findOne.mockResolvedValueOnce(
      makeVersion('v2', 2, FormTemplateVersionStatus.PUBLISHED),
    );
    await expect(
      service.discardDraftVersion(ORG, TEMPLATE_ID, 2),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(versionRepo.delete).toHaveBeenCalledTimes(1);
  });
});
