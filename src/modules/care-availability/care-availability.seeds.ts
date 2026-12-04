import type { Repository } from 'typeorm';

import {
  SystemConfig,
  SystemConfigCategory,
} from '../system-config/entities/system-config.entity';
import {
  CARE_AVAILABILITY_CATEGORIES,
  type CareAvailabilityCategory,
} from './care-availability.constants';

const CARE_AVAILABILITY_SEED_LOCK_NAMESPACE = 'care_availability_seed';

export type CareAvailabilitySeedItem = {
  label: string;
  seedKey: string;
};

/** `Full Time` -> `FULL_TIME`, `7am-9am` -> `7AM_9AM`, `Autism / ASD` -> `AUTISM_ASD`. */
function toSeedKey(label: string): string {
  return label
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function items(labels: string[]): CareAvailabilitySeedItem[] {
  return labels.map((label) => ({ label, seedKey: toSeedKey(label) }));
}

export const CARE_AVAILABILITY_SEEDS: Record<
  CareAvailabilityCategory,
  CareAvailabilitySeedItem[]
> = {
  CARE_EMPLOYMENT_TYPE: items(['Full Time', 'Part Time']),
  CARE_MILES: items(['1-5', '6-10', '11-15', 'Greater than 15', 'Depends']),
  CARE_EMERGENCY_DISTANCE: items([
    '1-5',
    '6-10',
    '11-15',
    'Greater Than 15',
    'Depends',
  ]),
  CARE_TIME_RANGE: items([
    '7am-9am',
    '9am-12pm',
    '12pm-3pm',
    '1pm-2pm',
    '3pm-6pm',
    '6pm-9pm',
    'Overnight',
  ]),
  CARE_NOT_WILLING: items([
    'Personal hygiene',
    'Showering/Bathing',
    'Shopping',
    'Dressing',
    'Toileting (Bowel/Bladder care)',
    'Mobility and transfers',
    'Housekeeping',
    'Decision Making',
    'Laundry',
    'Meal preparation',
    'Other',
  ]),
  CARE_NURSE_SKILL: items([
    'Injections',
    'Oxygen Administration',
    'Eating/Tube feeding',
    'Ostomy Care',
    'Suction',
    'Catheter Care',
    'Other',
  ]),
  CARE_OIS_LEVEL: items([
    'Basic',
    'General',
    'Intermediate',
    'Advanced/Crisis',
    'Other',
  ]),
  CARE_LANGUAGE: items([
    'English',
    'Spanish',
    'American Sign Language',
    'Russian',
    'Other',
  ]),
  CARE_SPECIALIZATION: items([
    'Autism / ASD',
    'Intellectual and Developmental Disabilities',
    'Medically Fragile',
    'Behavioral Support',
    "Dementia / Alzheimer's",
    'Mobility / Wheelchair',
    'Pediatric',
    'Aging',
    'Mental Health',
    'Seizure Disorders',
    'Diabetes Care',
    'Hospice / End of Life',
    'Dual Diagnosis',
    'Community Inclusion',
    'Communication Support',
  ]),
};

/**
 * Inserts any care availability option that has no row yet for the org.
 * Identity is `metadata.seedKey` (not label), and soft-deleted rows count as
 * existing, so an admin's rename or delete is never undone. Never recovers.
 *
 * Existing seed keys are loaded with one query (soft-deleted included), and
 * the whole check-then-insert runs in a transaction holding a per-org advisory
 * lock, so concurrent first reads cannot insert the same seedKey twice.
 */
export async function seedCareAvailabilityOptions(
  repo: Repository<SystemConfig>,
  orgId: string,
): Promise<void> {
  await repo.manager.transaction(async (manager) => {
    // Two-key form: (namespace, org). Released automatically at commit/rollback.
    await manager.query(
      'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
      [CARE_AVAILABILITY_SEED_LOCK_NAMESPACE, orgId],
    );

    const rows: Array<{ category: string; seedKey: string | null }> =
      await manager
        .createQueryBuilder(SystemConfig, 'sc')
        .withDeleted()
        .select('sc.category', 'category')
        .addSelect("sc.metadata->>'seedKey'", 'seedKey')
        .where('sc.org_id = :orgId', { orgId })
        .andWhere('sc.category IN (:...categories)', {
          categories: [...CARE_AVAILABILITY_CATEGORIES],
        })
        .getRawMany();

    const existing = new Set(
      rows
        .filter((row) => row.seedKey)
        .map((row) => `${row.category}:${row.seedKey}`),
    );

    const missing: SystemConfig[] = [];
    for (const category of CARE_AVAILABILITY_CATEGORIES) {
      const seeds = CARE_AVAILABILITY_SEEDS[category];
      for (let index = 0; index < seeds.length; index += 1) {
        const item = seeds[index];
        if (existing.has(`${category}:${item.seedKey}`)) continue;
        missing.push(
          manager.create(SystemConfig, {
            orgId,
            category: category as unknown as SystemConfigCategory,
            label: item.label,
            isSystem: false,
            isActive: true,
            sortOrder: index,
            metadata: { seedKey: item.seedKey },
          }),
        );
      }
    }

    if (missing.length > 0) {
      await manager.save(SystemConfig, missing);
    }
  });
}
