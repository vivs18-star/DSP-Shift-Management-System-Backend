/**
 * Integration / e2e-style coverage for care-supports drag-reorder and
 * parent-changing. Uses a throwaway Postgres database and synthetic labels
 * only — never the application DB, never real client data.
 *
 * Run: PGPASSWORD=... npm run test:e2e -- --testPathPattern=system-config-hierarchy
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import {
  SystemConfig,
  SystemConfigCategory,
} from '../src/modules/system-config/entities/system-config.entity';
import { SystemConfigService } from '../src/modules/system-config/system-config.service';

const ORG = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const OTHER_ORG = 'ffffffff-1111-4222-8333-444444444444';

function unwrapData<T>(payload: unknown): T {
  if (
    payload &&
    typeof payload === 'object' &&
    'data' in payload &&
    payload.data !== undefined
  ) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

describe('SystemConfig hierarchy + reorder (integration e2e)', () => {
  let admin: DataSource;
  let ds: DataSource;
  let repo: Repository<SystemConfig>;
  let service: SystemConfigService;

  beforeAll(async () => {
    const password = process.env.DB_PASSWORD ?? process.env.PGPASSWORD ?? '';
    const host = process.env.DB_HOST ?? 'localhost';
    const port = Number(process.env.DB_PORT ?? 5432);
    const user = process.env.DB_USER ?? 'postgres';

    admin = new DataSource({
      type: 'postgres',
      host,
      port,
      username: user,
      password,
      database: 'postgres',
    });
    await admin.initialize();
    await admin.query('DROP DATABASE IF EXISTS rg_hierarchy_e2e_tmp');
    await admin.query('CREATE DATABASE rg_hierarchy_e2e_tmp');

    ds = new DataSource({
      type: 'postgres',
      host,
      port,
      username: user,
      password,
      database: 'rg_hierarchy_e2e_tmp',
      entities: [SystemConfig],
      namingStrategy: new SnakeNamingStrategy(),
      synchronize: true,
    });
    await ds.initialize();
    repo = ds.getRepository(SystemConfig);
    service = new SystemConfigService(repo);
  }, 60_000);

  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy();
    if (admin?.isInitialized) {
      await admin.query('DROP DATABASE IF EXISTS rg_hierarchy_e2e_tmp');
      await admin.destroy();
    }
  });

  beforeEach(async () => {
    await repo.clear();
  });

  const seedCategories = async (orgId = ORG) => {
    await service.findByCategory(
      orgId,
      SystemConfigCategory.CARE_PLAN_CATEGORY,
    );
  };

  const listOptions = async (orgId = ORG) => {
    const res = await service.findByCategory(
      orgId,
      SystemConfigCategory.CARE_PLAN_OPTION,
    );
    return unwrapData<SystemConfig[]>(res);
  };

  const listCategories = async (orgId = ORG) => {
    const res = await service.findByCategory(
      orgId,
      SystemConfigCategory.CARE_PLAN_CATEGORY,
    );
    return unwrapData<SystemConfig[]>(res);
  };

  const findByLabel = (items: SystemConfig[], label: string) => {
    const hit = items.find((item) => item.label === label);
    if (!hit) throw new Error(`Missing option "${label}"`);
    return hit;
  };

  // ---------------------------------------------------------------------------
  // Drag-and-drop / reorder (CARE_PLAN_CATEGORY)
  // ---------------------------------------------------------------------------

  describe('category drag-and-drop reorder', () => {
    it('persists a full reverse reorder across refetch', async () => {
      await seedCategories();
      const before = await listCategories();
      expect(before.length).toBeGreaterThanOrEqual(4);

      const reversed = [...before].reverse().map((row) => row.id);
      await service.reorder(ORG, {
        category: SystemConfigCategory.CARE_PLAN_CATEGORY,
        orderedIds: reversed,
      });

      const after = await listCategories();
      expect(after.map((row) => row.id)).toEqual(reversed);
      expect(after.map((row) => row.sortOrder)).toEqual(
        reversed.map((_, i) => i),
      );
    });

    it('rejects a reorder that omits an item', async () => {
      await seedCategories();
      const rows = await listCategories();
      await expect(
        service.reorder(ORG, {
          category: SystemConfigCategory.CARE_PLAN_CATEGORY,
          orderedIds: rows.slice(1).map((r) => r.id),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a reorder that includes an unknown id', async () => {
      await seedCategories();
      const rows = await listCategories();
      const fake = '99999999-9999-4999-8999-999999999999';
      await expect(
        service.reorder(ORG, {
          category: SystemConfigCategory.CARE_PLAN_CATEGORY,
          orderedIds: [...rows.slice(1).map((r) => r.id), fake],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('does not leak reorder across orgs (tenant isolation)', async () => {
      await seedCategories(ORG);
      await seedCategories(OTHER_ORG);

      const orgA = await listCategories(ORG);
      const orgBBefore = await listCategories(OTHER_ORG);
      const orgBOrder = orgBBefore.map((r) => r.id);

      await service.reorder(ORG, {
        category: SystemConfigCategory.CARE_PLAN_CATEGORY,
        orderedIds: [...orgA].reverse().map((r) => r.id),
      });

      const orgBAfter = await listCategories(OTHER_ORG);
      expect(orgBAfter.map((r) => r.id)).toEqual(orgBOrder);
    });
  });

  // ---------------------------------------------------------------------------
  // "One Summary for Entire Section" category flag
  // ---------------------------------------------------------------------------

  describe('one summary for entire section flag', () => {
    it('defaults to false and persists when enabled', async () => {
      await seedCategories();
      const categories = await listCategories();
      expect(categories.length).toBeGreaterThan(0);
      for (const row of categories) {
        expect(row.metadata?.oneSummaryForSection).not.toBe(true);
      }

      const target = categories[0];
      const updated = unwrapData<SystemConfig>(
        await service.update(target.id, ORG, {
          metadata: { ...target.metadata, oneSummaryForSection: true },
        }),
      );
      expect(updated.metadata?.oneSummaryForSection).toBe(true);

      const after = await listCategories();
      const reloaded = after.find((row) => row.id === target.id);
      expect(reloaded?.metadata?.oneSummaryForSection).toBe(true);
      expect(reloaded?.metadata?.condensed).toBe(
        target.metadata?.condensed === true,
      );
    });
  });

  // ---------------------------------------------------------------------------
  // Parent changing + hierarchy edge cases (CARE_PLAN_OPTION)
  // ---------------------------------------------------------------------------

  describe('parent changing', () => {
    it('moves a seeded leaf from Dressing up to ADLs & IADLs and keeps it after re-seed', async () => {
      await seedCategories();
      let options = await listOptions();

      const adls = findByLabel(options, 'ADLs & IADLs');
      const dressing = findByLabel(options, 'Dressing');
      // Prefer a real Dressing child if present; otherwise create a synthetic one.
      let mobility = options.find(
        (o) =>
          o.metadata?.parentId === dressing.id &&
          o.label.toLowerCase().includes('mobility'),
      );
      if (!mobility) {
        const created = unwrapData<SystemConfig>(
          await service.create(ORG, {
            category: SystemConfigCategory.CARE_PLAN_OPTION,
            label: 'E2E Mobility Probe',
            metadata: {
              categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
              isParent: false,
              parentId: dressing.id,
            },
          }),
        );
        mobility = created;
      }

      expect(mobility.metadata?.parentId).toBe(dressing.id);

      const updated = unwrapData<SystemConfig>(
        await service.update(mobility.id, ORG, {
          metadata: {
            categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
            isParent: false,
            parentId: adls.id,
          },
        }),
      );

      expect(updated.metadata?.parentId).toBe(adls.id);
      expect(updated.metadata?.seedHierarchyOverridden).toBe(true);

      // The original bug: lazy re-seed on fetch silently undid the move.
      options = await listOptions();
      const afterRefetch = findByLabel(options, mobility.label);
      expect(afterRefetch.metadata?.parentId).toBe(adls.id);
      expect(afterRefetch.metadata?.seedHierarchyOverridden).toBe(true);
    });

    it('allows a mid-level parent (Dressing under ADLs) to keep children', async () => {
      await seedCategories();
      const options = await listOptions();
      const dressing = findByLabel(options, 'Dressing');
      expect(dressing.metadata?.isParent).toBe(true);
      expect(dressing.metadata?.parentId).toBeTruthy();

      const children = options.filter(
        (o) => o.metadata?.parentId === dressing.id,
      );
      expect(children.length).toBeGreaterThan(0);
    });

    it('rejects self-parenting', async () => {
      await seedCategories();
      const options = await listOptions();
      const dressing = findByLabel(options, 'Dressing');

      await expect(
        service.update(dressing.id, ORG, {
          metadata: {
            categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
            isParent: true,
            parentId: dressing.id,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects moving an item under its own descendant (cycle)', async () => {
      await seedCategories();
      const options = await listOptions();
      const dressing = findByLabel(options, 'Dressing');
      const child = options.find((o) => o.metadata?.parentId === dressing.id);
      expect(child).toBeTruthy();

      // Promote the child to a parent first so it is a valid "parent item", then
      // try to hang Dressing under it — that would cycle.
      await service.update(child!.id, ORG, {
        metadata: {
          categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
          isParent: true,
          parentId: dressing.id,
        },
      });

      await expect(
        service.update(dressing.id, ORG, {
          metadata: {
            categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
            isParent: true,
            parentId: child!.id,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects nesting deeper than 3 levels', async () => {
      await seedCategories();
      const options = await listOptions();
      const dressing = findByLabel(options, 'Dressing');
      const leaf = options.find((o) => o.metadata?.parentId === dressing.id);
      expect(leaf).toBeTruthy();

      // Make the leaf a parent, then try to attach a 4th-level child under it.
      await service.update(leaf!.id, ORG, {
        metadata: {
          categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
          isParent: true,
          parentId: dressing.id,
        },
      });

      await expect(
        service.create(ORG, {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'E2E Depth Overflow',
          metadata: {
            categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
            isParent: false,
            parentId: leaf!.id,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a parent that is not marked isParent', async () => {
      await seedCategories();
      const options = await listOptions();
      const dressing = findByLabel(options, 'Dressing');
      const leaf = options.find((o) => o.metadata?.parentId === dressing.id);
      expect(leaf).toBeTruthy();
      expect(leaf!.metadata?.isParent).not.toBe(true);

      await expect(
        service.create(ORG, {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'E2E Under Non Parent',
          metadata: {
            categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
            isParent: false,
            parentId: leaf!.id,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a parent from a different category', async () => {
      await seedCategories();
      const options = await listOptions();
      const adls = findByLabel(options, 'ADLs & IADLs');

      // Create a Risks parent, then try to hang a Risks child under ADLs.
      const riskParent = unwrapData<SystemConfig>(
        await service.create(ORG, {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'E2E Risk Parent',
          metadata: {
            categoryKey: 'IDENTIFIED_RISKS',
            isParent: true,
            parentId: null,
          },
        }),
      );

      await expect(
        service.create(ORG, {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'E2E Cross Category Child',
          metadata: {
            categoryKey: 'IDENTIFIED_RISKS',
            isParent: false,
            parentId: adls.id,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Valid same-category attach still works.
      const child = unwrapData<SystemConfig>(
        await service.create(ORG, {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'E2E Risk Child',
          metadata: {
            categoryKey: 'IDENTIFIED_RISKS',
            isParent: false,
            parentId: riskParent.id,
          },
        }),
      );
      expect(child.metadata?.parentId).toBe(riskParent.id);
    });

    it('blocks deleting a parent that still has children', async () => {
      await seedCategories();
      const parent = unwrapData<SystemConfig>(
        await service.create(ORG, {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'E2E Deletable Parent',
          metadata: {
            categoryKey: 'CHECKLIST',
            isParent: true,
            parentId: null,
          },
        }),
      );
      await service.create(ORG, {
        category: SystemConfigCategory.CARE_PLAN_OPTION,
        label: 'E2E Deletable Child',
        metadata: {
          categoryKey: 'CHECKLIST',
          isParent: false,
          parentId: parent.id,
        },
      });

      await expect(service.remove(parent.id, ORG)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('blocks deleting system-seeded items', async () => {
      await seedCategories();
      const options = await listOptions();
      const dressing = findByLabel(options, 'Dressing');
      expect(dressing.isSystem).toBe(true);

      await expect(service.remove(dressing.id, ORG)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('allows moving a custom leaf to top-level (clear parent)', async () => {
      await seedCategories();
      const options = await listOptions();
      const dressing = findByLabel(options, 'Dressing');

      const leaf = unwrapData<SystemConfig>(
        await service.create(ORG, {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'E2E Promote To Top',
          metadata: {
            categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
            isParent: false,
            parentId: dressing.id,
          },
        }),
      );

      const updated = unwrapData<SystemConfig>(
        await service.update(leaf.id, ORG, {
          metadata: {
            categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
            isParent: false,
            parentId: null,
          },
        }),
      );
      expect(updated.metadata?.parentId).toBeNull();
    });

    it('allows case-sensitive sibling labels under Mental Health', async () => {
      await seedCategories();
      const options = await listOptions();
      const mentalHealth = findByLabel(options, 'Mental Health');
      const mentalHealthChild = options.find(
        (o) =>
          o.label === 'Mental health' &&
          o.metadata?.parentId === mentalHealth.id,
      );
      expect(mentalHealthChild).toBeTruthy();
      expect(mentalHealth.id).not.toBe(mentalHealthChild!.id);
    });
  });

  // ---------------------------------------------------------------------------
  // "If checked, show" linkage (CARE_PLAN_OPTION)
  // ---------------------------------------------------------------------------

  describe('if checked, show linkage', () => {
    const createOption = async (label: string, extra = {}, orgId = ORG) =>
      unwrapData<SystemConfig>(
        await service.create(orgId, {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label,
          metadata: { categoryKey: 'CHECKLIST', isParent: false },
          ...extra,
        }),
      );

    it('creates, lists, replaces and clears links', async () => {
      await seedCategories();
      const prevent = await createOption('E2E Did you attempt to prevent it?');
      const report = await createOption('E2E Would you like to file a report?');
      const biting = await createOption('E2E Biting Risk', {
        showWhenCheckedItemIds: [prevent.id, report.id],
      });
      expect(biting.metadata?.showWhenCheckedItemIds).toEqual([
        prevent.id,
        report.id,
      ]);

      const listed = findByLabel(await listOptions(), 'E2E Biting Risk');
      expect(listed.metadata?.showWhenCheckedItemIds).toEqual([
        prevent.id,
        report.id,
      ]);

      // A metadata-only edit keeps the links.
      const renamed = unwrapData<SystemConfig>(
        await service.update(biting.id, ORG, {
          label: 'E2E Biting Risk Renamed',
          metadata: { categoryKey: 'CHECKLIST', isParent: false },
        }),
      );
      expect(renamed.metadata?.showWhenCheckedItemIds).toEqual([
        prevent.id,
        report.id,
      ]);

      const replaced = unwrapData<SystemConfig>(
        await service.update(biting.id, ORG, {
          showWhenCheckedItemIds: [report.id],
        }),
      );
      expect(replaced.metadata?.showWhenCheckedItemIds).toEqual([report.id]);

      const cleared = unwrapData<SystemConfig>(
        await service.update(biting.id, ORG, { showWhenCheckedItemIds: [] }),
      );
      expect(cleared.metadata?.showWhenCheckedItemIds).toEqual([]);
    });

    it('rejects self links, unknown items, other-org items and loops', async () => {
      await seedCategories();
      await seedCategories(OTHER_ORG);
      const a = await createOption('E2E Link A');
      const b = await createOption('E2E Link B', {
        showWhenCheckedItemIds: [a.id],
      });
      const foreign = await createOption('E2E Foreign', {}, OTHER_ORG);

      await expect(
        service.update(a.id, ORG, { showWhenCheckedItemIds: [a.id] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.update(a.id, ORG, {
          showWhenCheckedItemIds: ['99999999-9999-4999-8999-999999999999'],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.update(a.id, ORG, { showWhenCheckedItemIds: [foreign.id] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.update(a.id, ORG, { showWhenCheckedItemIds: [b.id] }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('drops links to an item when it is deleted', async () => {
      await seedCategories();
      const target = await createOption('E2E Link Target');
      const trigger = await createOption('E2E Link Trigger', {
        showWhenCheckedItemIds: [target.id],
      });

      await service.remove(target.id, ORG);

      const after = findByLabel(await listOptions(), trigger.label);
      expect(after.metadata?.showWhenCheckedItemIds).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------
  // Category-level "Time Required" / "Notes Required" defaults
  // ---------------------------------------------------------------------------

  describe('category time / notes required defaults', () => {
    const checklistCategory = async () =>
      findByLabel(await listCategories(), 'Checklist');

    const setCategoryDefaults = async (
      timeRequired: boolean,
      notesRequired: boolean,
    ) => {
      const category = await checklistCategory();
      return unwrapData<SystemConfig>(
        await service.update(category.id, ORG, {
          metadata: { timeRequired, notesRequired },
        }),
      );
    };

    const createOption = async (label: string, metadata = {}) =>
      unwrapData<SystemConfig>(
        await service.create(ORG, {
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label,
          metadata: { categoryKey: 'CHECKLIST', isParent: false, ...metadata },
        }),
      );

    it('stores both settings on the category, defaulting to false', async () => {
      await seedCategories();
      const created = unwrapData<SystemConfig>(
        await service.create(ORG, {
          category: SystemConfigCategory.CARE_PLAN_CATEGORY,
          label: 'E2E Category Defaults',
          metadata: { color: '#ABCDEF' },
        }),
      );
      expect(created.metadata?.timeRequired).toBe(false);
      expect(created.metadata?.notesRequired).toBe(false);

      const updated = await setCategoryDefaults(true, true);
      expect(updated.metadata?.timeRequired).toBe(true);
      expect(updated.metadata?.notesRequired).toBe(true);
    });

    it('new care supports inherit the category defaults', async () => {
      await seedCategories();
      await setCategoryDefaults(true, false);
      const option = await createOption('E2E Inherits Defaults');
      expect(option.metadata?.timeRequired).toBe(true);
      expect(option.metadata?.notesRequired).toBe(false);
    });

    it('lets an admin override each care support individually', async () => {
      await seedCategories();
      await setCategoryDefaults(true, true);
      const option = await createOption('E2E Override', {
        timeRequired: false,
      });
      expect(option.metadata?.timeRequired).toBe(false);
      expect(option.metadata?.notesRequired).toBe(true);

      const edited = unwrapData<SystemConfig>(
        await service.update(option.id, ORG, {
          metadata: { categoryKey: 'CHECKLIST', notesRequired: false },
        }),
      );
      expect(edited.metadata?.timeRequired).toBe(false);
      expect(edited.metadata?.notesRequired).toBe(false);
    });

    it('does not rewrite existing care supports when the category changes', async () => {
      await seedCategories();
      await setCategoryDefaults(false, false);
      const option = await createOption('E2E Not Retroactive');
      await setCategoryDefaults(true, true);

      const listed = findByLabel(await listOptions(), option.label);
      expect(listed.metadata?.timeRequired).toBe(false);
      expect(listed.metadata?.notesRequired).toBe(false);

      // A later edit that does not touch the settings keeps them too.
      const renamed = unwrapData<SystemConfig>(
        await service.update(option.id, ORG, {
          label: 'E2E Not Retroactive Renamed',
        }),
      );
      expect(renamed.metadata?.timeRequired).toBe(false);
      expect(renamed.metadata?.notesRequired).toBe(false);
    });

    it('shows legacy care supports with their category defaults', async () => {
      await seedCategories();
      await setCategoryDefaults(true, false);
      const legacy = await repo.save(
        repo.create({
          orgId: ORG,
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'E2E Legacy Item',
          isSystem: false,
          sortOrder: 999,
          metadata: { categoryKey: 'CHECKLIST', isParent: false },
        }),
      );
      const listed = findByLabel(await listOptions(), legacy.label);
      expect(listed.metadata?.timeRequired).toBe(true);
      expect(listed.metadata?.notesRequired).toBe(false);
    });
  });
});
