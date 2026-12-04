import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  SystemConfig,
  SystemConfigCategory,
  SystemConfigMetadata,
} from './entities/system-config.entity';
import { CreateSystemConfigDto } from './dto/create-system-config.dto';
import { ReorderSystemConfigDto } from './dto/reorder-system-config.dto';
import { UpdateSystemConfigDto } from './dto/update-system-config.dto';
import { successResponse } from '@common/utils';
import {
  buildCarePlanOptionSeedMetadata,
  CARE_PLAN_OPTION_SEED_GROUPS,
  type CarePlanOptionSeedItem,
} from './care-plan-option-seed.defaults';
import {
  carePlanOptionParentIds,
  carePlanOptionParentsError,
  requestedCarePlanOptionParentIds,
  sameCarePlanOptionParentIds,
  withCarePlanOptionParentIds,
} from './care-plan-option-parents.util';
import { isCareAvailabilityCategory } from '../care-availability/care-availability.constants';
import { seedCareAvailabilityOptions } from '../care-availability/care-availability.seeds';
import {
  assertValidShowWhenCheckedLinks,
  CarePlanLinkageError,
  normalizeShowWhenCheckedIds,
  showWhenCheckedIdsOf,
} from './care-plan-option-linkage.util';
import {
  CARE_PLAN_REQUIREMENT_KEYS,
  categoryRequirementDefaults,
  resolveCarePlanOptionRequirements,
} from './care-plan-requirement-defaults.util';

type SystemDefaultItem = {
  label: string;
  metadata?: SystemConfigMetadata;
};

/** Fixed (system-seeded) items per category */
const SYSTEM_DEFAULTS: Record<string, SystemDefaultItem[]> = {
  [SystemConfigCategory.DSP_STATUS]: [
    { label: 'Active' },
    { label: 'Inactive' },
    { label: 'Invited' },
  ],
  // `Goals` and `Support Needs` were retired in favour of the tiered categories
  // below; see RetireLegacyCarePlanCategories1787000000003. `Checklist` stays as
  // the default grouping for items that carry no category.
  [SystemConfigCategory.CARE_PLAN_CATEGORY]: [
    {
      label: 'Checklist',
      metadata: { key: 'CHECKLIST', color: '#DCFCE7' },
    },
    {
      label: 'Support Needs (ADL/IADL)',
      metadata: { key: 'SUPPORT_NEEDS_ADL_IADL', color: '#FFD6F5' },
    },
    {
      label: 'Identified Risks',
      metadata: { key: 'IDENTIFIED_RISKS', color: '#FECACA' },
    },
    {
      label: 'Desired Outcomes/Goals',
      metadata: { key: 'DESIRED_OUTCOMES_GOALS', color: '#BFDBFE' },
    },
  ],
  [SystemConfigCategory.HOURS_POOL]: [
    {
      label: 'Total 1:1',
      metadata: { key: 'ONE_TO_ONE', ratioLabel: '1:1', eXPRESCode: 'NA' },
    },
    {
      label: 'Total 2:1',
      metadata: { key: 'TWO_TO_ONE', ratioLabel: '2:1', eXPRESCode: 'ZC' },
    },
    {
      label: 'Total 3:1',
      metadata: { key: 'THREE_TO_ONE', ratioLabel: '3:1', eXPRESCode: 'R3' },
    },
    {
      label: 'Total 1:2',
      metadata: { key: 'ONE_TO_TWO', ratioLabel: '1:2', eXPRESCode: 'RB' },
    },
  ],
};

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

/**
 * Categories that non-admin actors (DSP, care coordinator) may read for display
 * purposes only. These hold no PHI: labels plus presentation metadata.
 */
const LOOKUP_CATEGORIES: ReadonlySet<SystemConfigCategory> = new Set([
  SystemConfigCategory.CARE_PLAN_CATEGORY,
  /** Org catalog labels + parentId used to group condensed shift items. */
  SystemConfigCategory.CARE_PLAN_OPTION,
  SystemConfigCategory.HOURS_POOL,
  SystemConfigCategory.CARE_EMPLOYMENT_TYPE,
  SystemConfigCategory.CARE_MILES,
  SystemConfigCategory.CARE_EMERGENCY_DISTANCE,
  SystemConfigCategory.CARE_TIME_RANGE,
  SystemConfigCategory.CARE_NOT_WILLING,
  SystemConfigCategory.CARE_NURSE_SKILL,
  SystemConfigCategory.CARE_OIS_LEVEL,
  SystemConfigCategory.CARE_LANGUAGE,
  SystemConfigCategory.CARE_SPECIALIZATION,
]);

function slugifyCategoryKey(label: string): string {
  const slug = label
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'CATEGORY';
}

const DEFAULT_CARE_PLAN_OPTION_CATEGORY_KEY = 'CHECKLIST';

/**
 * Response view of a row: CARE_PLAN_OPTION rows stored before `parentIds`
 * existed get it derived from the legacy `parentId`. The entity itself is not
 * mutated; the row is written in the new shape the next time it is saved.
 */
function withDerivedParentIds(item: SystemConfig): SystemConfig {
  if (item.category !== SystemConfigCategory.CARE_PLAN_OPTION) return item;
  const metadata = withCarePlanOptionParentIds(item.id, item.metadata);
  if (metadata === item.metadata) return item;
  return { ...item, metadata: metadata ?? null };
}

/** Care supports items nest at most three levels: item > sub-item > sub-sub-item. */
const MAX_CARE_PLAN_OPTION_DEPTH = 3;

const DEFAULT_CARE_PLAN_CATEGORY_STATUS_OPTIONS: NonNullable<
  SystemConfigMetadata['statusOptions']
> = [
  { key: 'PENDING', label: 'Pending', isSystem: true },
  {
    key: 'COMPLETED',
    label: 'Completed',
    isSystem: true,
    requireComment: false,
    requireTime: false,
    commentHelpText: 'Notes',
    timeHelpText: 'Time In/Out',
  },
  {
    key: 'SKIPPED',
    label: 'Skipped',
    isSystem: true,
    requireComment: true,
    commentHelpText: 'Notes',
  },
];

function defaultCarePlanCategoryMetadata(
  partial?: SystemConfigMetadata | null,
): SystemConfigMetadata {
  return {
    ...(partial ?? {}),
    aiSummaryAvailable: partial?.aiSummaryAvailable ?? false,
    condensed: partial?.condensed === true,
    oneSummaryForSection: partial?.oneSummaryForSection === true,
    // Defaults inherited by the category's care supports items.
    ...categoryRequirementDefaults(partial),
    statusOptions:
      Array.isArray(partial?.statusOptions) && partial.statusOptions.length > 0
        ? partial.statusOptions
        : DEFAULT_CARE_PLAN_CATEGORY_STATUS_OPTIONS.map((opt) => ({ ...opt })),
  };
}

function normalizeCarePlanOptionMetadata(
  metadata?: Record<string, unknown> | null,
  existing?: SystemConfigMetadata | null,
): SystemConfigMetadata {
  const merged: SystemConfigMetadata = {
    ...(existing ?? {}),
    ...(metadata ?? {}),
  };
  const raw =
    typeof merged.categoryKey === 'string' ? merged.categoryKey.trim() : '';
  const categoryKey = raw
    ? raw.toUpperCase()
    : DEFAULT_CARE_PLAN_OPTION_CATEGORY_KEY;
  if (categoryKey === 'OTHER') {
    throw new BadRequestException(
      '"Other" is a built-in checklist item, not a category',
    );
  }
  merged.categoryKey = categoryKey;
  // isParent and parentId are independent: a mid-level item (e.g. "Dressing")
  // is both a sub-item of its parent and a parent to its own sub-items.
  merged.isParent = merged.isParent === true;
  // Required items must be checked before the DSP can clock out.
  merged.isRequired = merged.isRequired === true;

  // An item may sit under several parents. `parentIds` is canonical; the
  // legacy `parentId` is still accepted and mirrors the first parent.
  let requested: string[] | undefined;
  try {
    requested = requestedCarePlanOptionParentIds(metadata ?? null);
    // A legacy client that echoes the stored metadata back and only edits
    // `parentId` must still be able to re-parent the item.
    if (
      requested !== undefined &&
      metadata?.parentIds !== undefined &&
      metadata?.parentId !== undefined
    ) {
      const existingIds = carePlanOptionParentIds(existing ?? null);
      const legacy = requestedCarePlanOptionParentIds({
        parentId: metadata.parentId,
      });
      if (
        legacy !== undefined &&
        sameCarePlanOptionParentIds(requested, existingIds) &&
        (legacy[0] ?? null) !== (existingIds[0] ?? null)
      ) {
        requested = legacy;
      }
    }
  } catch (error) {
    throw new BadRequestException((error as Error).message);
  }
  const parentIds = requested ?? carePlanOptionParentIds(existing ?? null);
  merged.parentIds = parentIds;
  merged.parentId = parentIds[0] ?? null;

  // Seed bookkeeping is server-owned; never accept it from a request payload.
  if (existing?.seedKey !== undefined) {
    merged.seedKey = existing.seedKey;
  } else {
    delete merged.seedKey;
  }
  if (existing?.seedHierarchyOverridden === true) {
    merged.seedHierarchyOverridden = true;
  } else {
    delete merged.seedHierarchyOverridden;
  }

  // "If checked, show" links: always a clean, de-duplicated id list.
  let linkIds: string[] | undefined;
  try {
    linkIds = normalizeShowWhenCheckedIds(merged.showWhenCheckedItemIds);
  } catch (error) {
    if (error instanceof CarePlanLinkageError) {
      throw new BadRequestException(error.message);
    }
    throw error;
  }
  merged.showWhenCheckedItemIds = linkIds ?? [];

  return merged;
}

function carePlanOptionCategoryKey(
  metadata?: SystemConfigMetadata | null,
): string {
  const raw =
    typeof metadata?.categoryKey === 'string'
      ? metadata.categoryKey.trim()
      : '';
  return raw ? raw.toUpperCase() : DEFAULT_CARE_PLAN_OPTION_CATEGORY_KEY;
}

/**
 * Fold the top-level `showWhenCheckedItemIds` DTO field into metadata. The
 * top-level field wins over a value inside `metadata`.
 */
function withShowWhenCheckedIds(
  category: SystemConfigCategory,
  metadata: Record<string, unknown> | undefined,
  ids: string[] | undefined,
): Record<string, unknown> | undefined {
  if (ids === undefined) return metadata;
  if (category !== SystemConfigCategory.CARE_PLAN_OPTION) {
    throw new BadRequestException(
      '"If checked, show" links are only supported on care supports items',
    );
  }
  return { ...(metadata ?? {}), showWhenCheckedItemIds: ids };
}

function sameIdList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

function normalizeMetadata(
  category: SystemConfigCategory,
  label: string,
  metadata?: Record<string, unknown> | null,
  existing?: SystemConfigMetadata | null,
): SystemConfigMetadata | null {
  if (category === SystemConfigCategory.CARE_PLAN_OPTION) {
    if (metadata === undefined && existing) {
      return normalizeCarePlanOptionMetadata(null, existing);
    }
    return normalizeCarePlanOptionMetadata(metadata, existing);
  }

  if (category !== SystemConfigCategory.CARE_PLAN_CATEGORY) {
    if (metadata === undefined) return existing ?? null;
    return metadata ?? null;
  }

  const merged: SystemConfigMetadata = {
    ...(existing ?? {}),
    ...(metadata ?? {}),
  };

  const keyRaw =
    typeof merged.key === 'string' && merged.key.trim()
      ? merged.key.trim().toUpperCase()
      : slugifyCategoryKey(label);
  merged.key = keyRaw;

  const colorRaw =
    typeof merged.color === 'string' ? merged.color.trim() : undefined;
  if (!colorRaw || !HEX_COLOR_RE.test(colorRaw)) {
    throw new BadRequestException(
      'Care plan category requires a valid hex color (e.g. #DBEAFE)',
    );
  }
  merged.color = colorRaw.toUpperCase();

  return defaultCarePlanCategoryMetadata(merged);
}

@Injectable()
export class SystemConfigService {
  constructor(
    @InjectRepository(SystemConfig)
    private readonly repo: Repository<SystemConfig>,
  ) {}

  /**
   * Ensure system-default items exist for the given org.
   * Called lazily on first fetch per org.
   */
  async seedDefaults(orgId: string) {
    for (const [category, items] of Object.entries(SYSTEM_DEFAULTS)) {
      for (let i = 0; i < items.length; i++) {
        const def = items[i];
        const exists = await this.repo.findOne({
          where: {
            orgId,
            category: category as SystemConfigCategory,
            label: def.label,
          },
          withDeleted: true,
        });
        if (!exists) {
          await this.repo.save(
            this.repo.create({
              orgId,
              category: category as SystemConfigCategory,
              label: def.label,
              isSystem: true,
              sortOrder: i,
              metadata: def.metadata ?? null,
            }),
          );
          continue;
        }

        // Backfill metadata / restore soft-deleted system defaults
        let dirty = false;
        if (exists.deletedAt) {
          exists.isActive = true;
          await this.repo.recover(exists);
          dirty = true;
        }
        if (def.metadata) {
          const current = exists.metadata ?? {};
          if (category === (SystemConfigCategory.HOURS_POOL as string)) {
            const needsKey =
              def.metadata.key && current.key !== def.metadata.key;
            const needseXPRESCode =
              def.metadata.eXPRESCode &&
              current.eXPRESCode !== def.metadata.eXPRESCode;
            const needsRatioLabel =
              def.metadata.ratioLabel &&
              current.ratioLabel !== def.metadata.ratioLabel;
            if (
              needsKey ||
              needseXPRESCode ||
              needsRatioLabel ||
              !exists.metadata
            ) {
              exists.metadata = {
                ...current,
                ...def.metadata,
                key: def.metadata.key ?? current.key,
              };
              dirty = true;
            }
          } else {
            const needsKey =
              def.metadata.key && current.key !== def.metadata.key;
            const needsColor = def.metadata.color && !current.color;
            const needsStatusOptions =
              !Array.isArray(current.statusOptions) ||
              current.statusOptions.length === 0;
            if (
              needsKey ||
              needsColor ||
              needsStatusOptions ||
              !exists.metadata
            ) {
              exists.metadata = defaultCarePlanCategoryMetadata({
                ...current,
                ...def.metadata,
                color: current.color ?? def.metadata.color,
                key: def.metadata.key ?? current.key,
              });
              dirty = true;
            }
          }
        }
        if (!exists.isSystem) {
          exists.isSystem = true;
          dirty = true;
        }
        if (dirty) {
          await this.repo.save(exists);
        }
      }
    }

    await this.seedCarePlanOptions(orgId);
  }

  /** One-time, non-restoring seed of the DSP care availability option lists. */
  async seedCareAvailabilityForOrg(orgId: string): Promise<void> {
    await seedCareAvailabilityOptions(this.repo, orgId);
  }

  private async seedCarePlanOptions(orgId: string) {
    let sortOrder = 0;

    const seedItem = async (
      item: CarePlanOptionSeedItem,
      categoryKey: string,
      parentId: string | null,
      ancestorIds: string[],
    ): Promise<void> => {
      if (ancestorIds.length + 1 > MAX_CARE_PLAN_OPTION_DEPTH) return;

      const metadata = buildCarePlanOptionSeedMetadata(
        categoryKey,
        item.label,
        {
          isParent: item.isParent === true || (item.children?.length ?? 0) > 0,
          parentId,
        },
      );
      const saved = await this.upsertCarePlanOptionSeed(
        orgId,
        item.label,
        metadata,
        sortOrder,
        ancestorIds,
      );
      sortOrder += 1;

      for (const child of item.children ?? []) {
        // An identical label would resolve to this row itself.
        if (child.label === item.label) continue;
        await seedItem(child, categoryKey, saved.id, [
          ...ancestorIds,
          saved.id,
        ]);
      }
    };

    for (const group of CARE_PLAN_OPTION_SEED_GROUPS) {
      for (const item of group.items) {
        await seedItem(item, group.categoryKey, null, []);
      }
    }
  }

  private async upsertCarePlanOptionSeed(
    orgId: string,
    label: string,
    metadata: SystemConfigMetadata,
    sortOrder: number,
    skipIfIds: string[] = [],
  ): Promise<SystemConfig> {
    const categoryKey = carePlanOptionCategoryKey(metadata);
    const seedKey = metadata.seedKey ?? null;
    // Rows seeded before seedKey existed are still matched on label + category.
    const existing =
      (seedKey
        ? await this.findCarePlanOptionBySeedKey(orgId, seedKey)
        : null) ??
      (await this.findCarePlanOptionByLabelAndCategoryKey(
        orgId,
        label,
        categoryKey,
        true,
      ));

    // Never let a seeded sub-item overwrite one of its own ancestors.
    if (existing && skipIfIds.includes(existing.id)) {
      return existing;
    }

    if (!existing) {
      return this.repo.save(
        this.repo.create({
          orgId,
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label,
          isSystem: true,
          sortOrder,
          metadata,
        }),
      );
    }

    let dirty = false;
    if (existing.deletedAt) {
      existing.isActive = true;
      await this.repo.recover(existing);
      dirty = true;
    }
    if (!existing.isSystem) {
      existing.isSystem = true;
      dirty = true;
    }
    const current = existing.metadata ?? {};
    // Once an admin has moved this row, the seed tree is no longer authoritative
    // for its placement; only fill in the identity it may be missing.
    const overridden = current.seedHierarchyOverridden === true;

    if (!overridden && existing.sortOrder !== sortOrder) {
      existing.sortOrder = sortOrder;
      dirty = true;
    }

    const seedParentIds =
      metadata.parentId !== undefined || metadata.parentIds !== undefined
        ? carePlanOptionParentIds(metadata)
        : carePlanOptionParentIds(current);

    const nextMetadata: SystemConfigMetadata = overridden
      ? { ...current, seedKey: current.seedKey ?? seedKey ?? undefined }
      : {
          ...current,
          categoryKey,
          isParent: metadata.isParent === true,
          parentIds: seedParentIds,
          parentId: seedParentIds[0] ?? null,
          seedKey: seedKey ?? current.seedKey,
        };

    const metadataChanged =
      current.categoryKey !== nextMetadata.categoryKey ||
      current.isParent !== nextMetadata.isParent ||
      (current.parentId ?? null) !== (nextMetadata.parentId ?? null) ||
      !Array.isArray(current.parentIds) !==
        !Array.isArray(nextMetadata.parentIds) ||
      !sameCarePlanOptionParentIds(
        carePlanOptionParentIds(current),
        carePlanOptionParentIds(nextMetadata),
      ) ||
      (current.seedKey ?? null) !== (nextMetadata.seedKey ?? null);

    if (metadataChanged) {
      existing.metadata = nextMetadata;
      dirty = true;
    }

    if (dirty) {
      return this.repo.save(existing);
    }
    return existing;
  }

  async findByCategory(orgId: string, category: SystemConfigCategory) {
    // Lazy-seed defaults on first access
    await this.seedDefaults(orgId);
    if (isCareAvailabilityCategory(category)) {
      await seedCareAvailabilityOptions(this.repo, orgId);
    }

    const loaded = await this.repo.find({
      where: { orgId, category },
      order: { isSystem: 'DESC', sortOrder: 'ASC', createdAt: 'ASC' },
    });
    const items =
      category === SystemConfigCategory.CARE_PLAN_OPTION
        ? await this.fillInheritedCarePlanOptionRequirements(orgId, loaded)
        : loaded;
    return successResponse(
      items.map((item) => withDerivedParentIds(item)),
      'System config items fetched',
    );
  }

  /**
   * Items saved before category-level defaults existed hold no value of their
   * own; show them with their category's current default (not persisted).
   * Returns copies: the loaded entities are left untouched.
   */
  private async fillInheritedCarePlanOptionRequirements(
    orgId: string,
    items: SystemConfig[],
  ): Promise<SystemConfig[]> {
    const needsFill = items.some((item) =>
      CARE_PLAN_REQUIREMENT_KEYS.some(
        (key) => typeof item.metadata?.[key] !== 'boolean',
      ),
    );
    if (!needsFill) return items;

    const categories = await this.repo.find({
      where: { orgId, category: SystemConfigCategory.CARE_PLAN_CATEGORY },
    });
    const byKey = new Map(
      categories
        .filter((row) => typeof row.metadata?.key === 'string')
        .map((row) => [row.metadata!.key as string, row.metadata]),
    );
    return items.map((item) => {
      const defaults = categoryRequirementDefaults(
        byKey.get(carePlanOptionCategoryKey(item.metadata)),
      );
      const metadata: SystemConfigMetadata = { ...(item.metadata ?? {}) };
      for (const key of CARE_PLAN_REQUIREMENT_KEYS) {
        if (typeof metadata[key] !== 'boolean') metadata[key] = defaults[key];
      }
      return { ...item, metadata };
    });
  }

  /**
   * Display-only lookup for actors without Settings access. Care availability
   * categories are lazily seeded here; other categories are read-only. Limited
   * to allowlisted, non-PHI categories.
   */
  async findLookupByCategory(orgId: string, category: SystemConfigCategory) {
    if (!LOOKUP_CATEGORIES.has(category)) {
      throw new ForbiddenException('Category is not available for lookup');
    }

    if (isCareAvailabilityCategory(category)) {
      await seedCareAvailabilityOptions(this.repo, orgId);
    }

    const loaded = await this.repo.find({
      where: { orgId, category, isActive: true },
      order: { isSystem: 'DESC', sortOrder: 'ASC', createdAt: 'ASC' },
    });
    const items =
      category === SystemConfigCategory.CARE_PLAN_OPTION
        ? await this.fillInheritedCarePlanOptionRequirements(orgId, loaded)
        : loaded;

    const data = items.map((item) => ({
      id: item.id,
      category: item.category,
      label: item.label,
      sortOrder: item.sortOrder,
      metadata: withDerivedParentIds(item).metadata,
    }));
    return successResponse(data, 'System config lookup fetched');
  }

  async findAll(orgId: string) {
    await this.seedDefaults(orgId);

    const items = await this.repo.find({
      where: { orgId },
      order: {
        category: 'ASC',
        isSystem: 'DESC',
        sortOrder: 'ASC',
        createdAt: 'ASC',
      },
    });

    // Group by category
    const grouped: Record<string, SystemConfig[]> = {};
    for (const item of items) {
      if (!grouped[item.category]) grouped[item.category] = [];
      grouped[item.category].push(withDerivedParentIds(item));
    }
    return successResponse(grouped, 'All system config items fetched');
  }

  async create(orgId: string, dto: CreateSystemConfigDto) {
    if (
      dto.category === SystemConfigCategory.CARE_PLAN_OPTION ||
      dto.category === SystemConfigCategory.CARE_PLAN_CATEGORY
    ) {
      await this.seedDefaults(orgId);
    }

    const preliminaryCategoryKey =
      dto.category === SystemConfigCategory.CARE_PLAN_OPTION
        ? carePlanOptionCategoryKey(dto.metadata ?? undefined)
        : undefined;

    const existing =
      dto.category === SystemConfigCategory.CARE_PLAN_OPTION
        ? await this.findCarePlanOptionByLabelAndCategoryKey(
            orgId,
            dto.label,
            preliminaryCategoryKey!,
            true,
          )
        : await this.repo.findOne({
            where: { orgId, category: dto.category, label: dto.label },
            withDeleted: true,
          });

    const isCarePlanOption =
      dto.category === SystemConfigCategory.CARE_PLAN_OPTION;
    // A new item starts with only the links it was given; a recovered
    // soft-deleted row must not resurrect its old links.
    const requestMetadata = isCarePlanOption
      ? withShowWhenCheckedIds(
          dto.category,
          dto.metadata,
          dto.showWhenCheckedItemIds ??
            (dto.metadata?.showWhenCheckedItemIds as string[] | undefined) ??
            [],
        )
      : withShowWhenCheckedIds(
          dto.category,
          dto.metadata,
          dto.showWhenCheckedItemIds,
        );

    const metadata = normalizeMetadata(
      dto.category,
      dto.label,
      requestMetadata,
      existing?.metadata,
    );

    if (existing && !existing.deletedAt) {
      throw new ConflictException(
        `"${dto.label}" already exists in ${dto.category}`,
      );
    }

    if (
      dto.category === SystemConfigCategory.CARE_PLAN_CATEGORY &&
      metadata?.key
    ) {
      if (metadata.key === 'OTHER') {
        throw new BadRequestException(
          '"Other" is a built-in checklist item, not a category',
        );
      }
      await this.assertUniqueCategoryKey(orgId, metadata.key, existing?.id);
    }

    if (
      dto.category === SystemConfigCategory.CARE_PLAN_OPTION &&
      metadata?.categoryKey
    ) {
      await this.assertKnownCarePlanCategoryKey(orgId, metadata.categoryKey);
      await this.assertValidCarePlanOptionParent(
        orgId,
        carePlanOptionParentIds(metadata),
        metadata.categoryKey,
        existing?.id,
      );
      await this.assertValidCarePlanOptionLinks(
        orgId,
        metadata.showWhenCheckedItemIds,
        existing?.id,
      );
      // A new (or recovered) item starts from its category's defaults unless
      // the request sets its own values.
      await this.applyCarePlanOptionRequirements(
        orgId,
        metadata,
        requestMetadata,
        null,
        false,
      );
    }

    if (existing && existing.deletedAt) {
      existing.isActive = true;
      existing.metadata = metadata;
      await this.repo.recover(existing);
      const saved = await this.repo.save(existing);
      return successResponse(saved, 'System config item created');
    }

    const siblings = await this.repo.find({
      where: { orgId, category: dto.category },
    });
    const maxSort = siblings.reduce(
      (max, row) => Math.max(max, row.sortOrder ?? 0),
      -1,
    );

    const item = this.repo.create({
      orgId,
      category: dto.category,
      label: dto.label,
      isSystem: false,
      metadata,
      sortOrder: maxSort + 1,
    });
    const saved = await this.repo.save(item);
    return successResponse(saved, 'System config item created');
  }

  async reorder(orgId: string, dto: ReorderSystemConfigDto) {
    const items = await this.repo.find({
      where: { orgId, category: dto.category },
    });
    const byId = new Map(items.map((item) => [item.id, item]));
    if (dto.orderedIds.length !== items.length) {
      throw new BadRequestException(
        'Reorder list must include every item in the category',
      );
    }
    for (const id of dto.orderedIds) {
      if (!byId.has(id)) {
        throw new BadRequestException('Invalid item in reorder list');
      }
    }

    await this.repo.manager.transaction(async (manager) => {
      for (let index = 0; index < dto.orderedIds.length; index += 1) {
        const id = dto.orderedIds[index];
        await manager.update(SystemConfig, { id, orgId }, { sortOrder: index });
      }
    });

    const refreshed = await this.repo.find({
      where: { orgId, category: dto.category },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    return successResponse(refreshed, 'System config order updated');
  }

  async update(id: string, orgId: string, dto: UpdateSystemConfigDto) {
    const item = await this.repo.findOne({ where: { id, orgId } });
    if (!item) {
      throw new NotFoundException('System config item not found');
    }

    if (dto.label !== undefined) {
      const label = dto.label.trim();
      if (!label) {
        throw new ConflictException('Label is required');
      }
      const categoryKey =
        item.category === SystemConfigCategory.CARE_PLAN_OPTION
          ? carePlanOptionCategoryKey(item.metadata)
          : undefined;
      const duplicate =
        item.category === SystemConfigCategory.CARE_PLAN_OPTION && categoryKey
          ? await this.findCarePlanOptionByLabelAndCategoryKey(
              orgId,
              label,
              categoryKey,
              true,
              item.id,
            )
          : await this.repo.findOne({
              where: { orgId, category: item.category, label },
              withDeleted: true,
            });
      if (duplicate && duplicate.id !== item.id) {
        throw new ConflictException(
          `"${label}" already exists in ${item.category}`,
        );
      }
      item.label = label;
    }

    const metadataInput = withShowWhenCheckedIds(
      item.category,
      dto.metadata,
      dto.showWhenCheckedItemIds,
    );

    if (metadataInput !== undefined) {
      const next = normalizeMetadata(
        item.category,
        item.label,
        metadataInput,
        item.metadata,
      );
      // System-seeded keys stay stable so existing care-plan items keep resolving
      if (item.isSystem && item.metadata?.key && next) {
        next.key = item.metadata.key;
      }
      if (
        item.category === SystemConfigCategory.CARE_PLAN_CATEGORY &&
        next?.key &&
        next.key !== item.metadata?.key
      ) {
        await this.assertUniqueCategoryKey(orgId, next.key, item.id);
      }
      if (
        item.category === SystemConfigCategory.CARE_PLAN_OPTION &&
        next?.categoryKey
      ) {
        await this.assertKnownCarePlanCategoryKey(orgId, next.categoryKey);
        await this.assertValidCarePlanOptionParent(
          orgId,
          carePlanOptionParentIds(next),
          next.categoryKey,
          item.id,
        );
        const nextLinks = next.showWhenCheckedItemIds ?? [];
        if (!sameIdList(nextLinks, showWhenCheckedIdsOf(item))) {
          await this.assertValidCarePlanOptionLinks(orgId, nextLinks, item.id);
        }
        // A seeded row that an admin re-parents or re-categorises must stop
        // being pulled back into the seed tree on the next lazy re-seed.
        const placementChanged =
          next.categoryKey !== carePlanOptionCategoryKey(item.metadata) ||
          !sameCarePlanOptionParentIds(
            carePlanOptionParentIds(next),
            carePlanOptionParentIds(item.metadata),
          ) ||
          next.isParent !== (item.metadata?.isParent === true);
        if (item.isSystem && placementChanged) {
          next.seedHierarchyOverridden = true;
        }
        await this.applyCarePlanOptionRequirements(
          orgId,
          next,
          metadataInput,
          item.metadata,
          next.categoryKey !== carePlanOptionCategoryKey(item.metadata),
        );
      }
      item.metadata = next;
    } else if (item.category === SystemConfigCategory.CARE_PLAN_OPTION) {
      const next = normalizeCarePlanOptionMetadata(null, item.metadata);
      await this.applyCarePlanOptionRequirements(
        orgId,
        next,
        undefined,
        item.metadata,
        false,
      );
      item.metadata = next;
    }

    const saved = await this.repo.save(item);
    return successResponse(saved, 'System config item updated');
  }

  async remove(id: string, orgId: string) {
    const item = await this.repo.findOne({ where: { id, orgId } });
    if (!item) {
      throw new NotFoundException('System config item not found');
    }
    if (item.isSystem) {
      throw new ForbiddenException('System default items cannot be deleted');
    }

    if (item.category === SystemConfigCategory.CARE_PLAN_OPTION) {
      const childCount = await this.repo
        .createQueryBuilder('sc')
        .where('sc.org_id = :orgId', { orgId })
        .andWhere('sc.category = :category', {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
        })
        .andWhere(
          "(sc.metadata->>'parentId' = :parentId OR sc.metadata->'parentIds' @> CAST(:parentIdsJson AS jsonb))",
          { parentId: id, parentIdsJson: JSON.stringify([id]) },
        )
        .andWhere('sc.deleted_at IS NULL')
        .getCount();
      if (childCount > 0) {
        throw new BadRequestException(
          'Cannot delete a parent item that still has sub-items',
        );
      }
    }

    await this.repo.softRemove(item);
    if (item.category === SystemConfigCategory.CARE_PLAN_OPTION) {
      await this.removeLinksToCarePlanOption(orgId, id);
    }
    return successResponse({ id }, 'System config item deleted');
  }

  /**
   * Matches labels exactly (case-sensitive) to mirror the unique index, so
   * sibling labels differing only by case are allowed (e.g. a "Mental health"
   * sub-item under the "Mental Health" parent).
   */
  private async findCarePlanOptionBySeedKey(
    orgId: string,
    seedKey: string,
  ): Promise<SystemConfig | null> {
    return this.repo
      .createQueryBuilder('sc')
      .where('sc.org_id = :orgId', { orgId })
      .andWhere('sc.category = :category', {
        category: SystemConfigCategory.CARE_PLAN_OPTION,
      })
      .andWhere("sc.metadata->>'seedKey' = :seedKey", { seedKey })
      .withDeleted()
      .getOne();
  }

  private async findCarePlanOptionByLabelAndCategoryKey(
    orgId: string,
    label: string,
    categoryKey: string,
    withDeleted = false,
    excludeId?: string,
  ): Promise<SystemConfig | null> {
    const qb = this.repo
      .createQueryBuilder('sc')
      .where('sc.org_id = :orgId', { orgId })
      .andWhere('sc.category = :category', {
        category: SystemConfigCategory.CARE_PLAN_OPTION,
      })
      .andWhere('sc.label = :label', { label })
      .andWhere(
        "COALESCE(sc.metadata->>'categoryKey', 'CHECKLIST') = :categoryKey",
        { categoryKey },
      );

    if (excludeId) {
      qb.andWhere('sc.id != :excludeId', { excludeId });
    }
    if (withDeleted) {
      qb.withDeleted();
    } else {
      qb.andWhere('sc.deleted_at IS NULL');
    }

    return qb.getOne();
  }

  private async assertValidCarePlanOptionParent(
    orgId: string,
    parentIds: string[],
    categoryKey: string,
    selfId?: string,
  ) {
    if (parentIds.length === 0) return;
    if (selfId && parentIds.includes(selfId)) {
      throw new BadRequestException('An item cannot be its own parent');
    }

    const options = await this.repo.find({
      where: { orgId, category: SystemConfigCategory.CARE_PLAN_OPTION },
    });

    const error = carePlanOptionParentsError({
      selfId,
      parentIds,
      categoryKey,
      options,
      maxDepth: MAX_CARE_PLAN_OPTION_DEPTH,
    });
    if (error) {
      throw new BadRequestException(error);
    }
  }

  private async assertValidCarePlanOptionLinks(
    orgId: string,
    targetIds: string[] | undefined,
    selfId?: string,
  ) {
    if (!targetIds || targetIds.length === 0) return;
    // Soft-deleted rows are excluded, so deleted and cross-org ids are unknown.
    const options = await this.repo.find({
      where: { orgId, category: SystemConfigCategory.CARE_PLAN_OPTION },
    });
    try {
      assertValidShowWhenCheckedLinks(selfId, targetIds, options);
    } catch (error) {
      if (error instanceof CarePlanLinkageError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  /** Drop links pointing at an item that is being deleted. */
  private async removeLinksToCarePlanOption(orgId: string, targetId: string) {
    const options = await this.repo.find({
      where: { orgId, category: SystemConfigCategory.CARE_PLAN_OPTION },
    });
    for (const option of options) {
      const ids = showWhenCheckedIdsOf(option);
      if (!ids.includes(targetId)) continue;
      option.metadata = {
        ...(option.metadata ?? {}),
        showWhenCheckedItemIds: ids.filter((id) => id !== targetId),
      };
      await this.repo.save(option);
    }
  }

  /**
   * Set the effective "Time Required" / "Notes Required" values on a care
   * supports item's metadata, inheriting its category's defaults where the
   * item has no explicit value (see care-plan-requirement-defaults.util.ts).
   */
  private async applyCarePlanOptionRequirements(
    orgId: string,
    target: SystemConfigMetadata,
    requestMetadata: Record<string, unknown> | null | undefined,
    existingMetadata: SystemConfigMetadata | null | undefined,
    categoryChanged: boolean,
  ): Promise<void> {
    const categoryKey = carePlanOptionCategoryKey(target);
    const category = await this.findCarePlanCategoryByKey(orgId, categoryKey);
    const resolved = resolveCarePlanOptionRequirements({
      requestMetadata,
      existingMetadata,
      categoryMetadata: category?.metadata,
      categoryChanged,
    });
    for (const key of CARE_PLAN_REQUIREMENT_KEYS) {
      target[key] = resolved[key];
    }
  }

  private async findCarePlanCategoryByKey(
    orgId: string,
    key: string,
  ): Promise<SystemConfig | null> {
    const categories = await this.repo.find({
      where: { orgId, category: SystemConfigCategory.CARE_PLAN_CATEGORY },
    });
    return categories.find((row) => row.metadata?.key === key) ?? null;
  }

  private async assertKnownCarePlanCategoryKey(orgId: string, key: string) {
    const siblings = await this.repo.find({
      where: { orgId, category: SystemConfigCategory.CARE_PLAN_CATEGORY },
    });
    const match = siblings.find((s) => s.metadata?.key === key);
    if (!match) {
      throw new BadRequestException(`Unknown care supports category "${key}"`);
    }
  }

  private async assertUniqueCategoryKey(
    orgId: string,
    key: string,
    excludeId?: string,
  ) {
    const siblings = await this.repo.find({
      where: { orgId, category: SystemConfigCategory.CARE_PLAN_CATEGORY },
    });
    const clash = siblings.find(
      (s) => s.metadata?.key === key && s.id !== excludeId,
    );
    if (clash) {
      throw new ConflictException(
        `Category key "${key}" is already used by "${clash.label}"`,
      );
    }
  }
}
