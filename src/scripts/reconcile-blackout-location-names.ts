/**
 * Reports blackout rule county/city strings that do not match reference tables.
 * Does not mutate blackout_times (matching still uses JSONB name arrays).
 *
 * Run: npx ts-node -r tsconfig-paths/register ./src/scripts/reconcile-blackout-location-names.ts
 */
import 'dotenv/config';
import AppDataSource from '@config/type-orm/type-orm.config';
import { BlackoutTime } from '@modules/blackout-time/entities/blackout-time.entity';
import { County } from '@modules/location/entities/county.entity';
import { City } from '@modules/location/entities/city.entity';
import { State } from '@modules/location/entities/state.entity';

async function main(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const blackoutRepo = AppDataSource.getRepository(BlackoutTime);
  const countyRepo = AppDataSource.getRepository(County);
  const cityRepo = AppDataSource.getRepository(City);
  const stateRepo = AppDataSource.getRepository(State);

  const states = await stateRepo.find({ select: ['id', 'name'] });
  const stateIds = states.map((s) => s.id);

  const countyRows = await countyRepo
    .createQueryBuilder('c')
    .select(['c.name'])
    .where('c.state_id IN (:...stateIds)', { stateIds })
    .getMany();
  const cityRows = await cityRepo
    .createQueryBuilder('c')
    .select(['c.name'])
    .where('c.state_id IN (:...stateIds)', { stateIds })
    .getMany();

  const countySet = new Set(
    countyRows.map((row) => row.name.trim().toLowerCase()),
  );
  const citySet = new Set(cityRows.map((row) => row.name.trim().toLowerCase()));

  const blackouts = await blackoutRepo.find({
    select: ['id', 'orgId', 'counties', 'cities'],
    withDeleted: false,
  });

  const unmatchedCounties = new Map<string, string[]>();
  const unmatchedCities = new Map<string, string[]>();

  for (const blackout of blackouts) {
    for (const county of blackout.counties ?? []) {
      const key = county.trim();
      if (!key) continue;
      if (!countySet.has(key.toLowerCase())) {
        const list = unmatchedCounties.get(key) ?? [];
        list.push(blackout.id);
        unmatchedCounties.set(key, list);
      }
    }
    for (const city of blackout.cities ?? []) {
      const key = city.trim();
      if (!key) continue;
      if (!citySet.has(key.toLowerCase())) {
        const list = unmatchedCities.get(key) ?? [];
        list.push(blackout.id);
        unmatchedCities.set(key, list);
      }
    }
  }

  console.log('Unmatched blackout county names:', unmatchedCounties.size);
  for (const [name, ids] of unmatchedCounties.entries()) {
    console.log(`  "${name}" in blackout ids: ${ids.join(', ')}`);
  }

  console.log('Unmatched blackout city names:', unmatchedCities.size);
  for (const [name, ids] of unmatchedCities.entries()) {
    console.log(`  "${name}" in blackout ids: ${ids.join(', ')}`);
  }

  await AppDataSource.destroy();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
