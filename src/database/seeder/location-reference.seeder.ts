import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { SeederLogger } from '.';
import { Seeder } from './seeder.interface';
import { Country } from '@modules/location/entities/country.entity';
import { State } from '@modules/location/entities/state.entity';
import { County } from '@modules/location/entities/county.entity';
import { City } from '@modules/location/entities/city.entity';

type StateSeedRow = { name: string; code: string };

const DATA_DIR = path.join(__dirname, 'data');

function readJson<T>(fileName: string): T {
  const filePath = path.join(DATA_DIR, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Missing ${filePath}. Deploy the location seed JSON beside the compiled seeder at dist/database/seeder/data.`,
    );
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

const BATCH_SIZE = 500;

type LocationMapping = {
  stateName: string;
  oldName: string;
  newName: string;
};

type GoogleMappingsFile = {
  cities?: LocationMapping[];
  counties?: LocationMapping[];
};

export class LocationReferenceSeeder implements Seeder {
  name = 'LocationReferenceSeeder';

  private async applyGoogleVerifiedRenames(
    queryRunner: import('typeorm').QueryRunner,
    stateNameToId: Map<string, string>,
  ): Promise<void> {
    const mappingsPath = path.join(
      DATA_DIR,
      'google-verified-location-mappings.json',
    );
    if (!fs.existsSync(mappingsPath)) return;

    const mappings = readJson<GoogleMappingsFile>(
      'google-verified-location-mappings.json',
    );
    let cityRenames = 0;
    let countyRenames = 0;

    for (const row of mappings.cities ?? []) {
      const stateId = stateNameToId.get(row.stateName);
      if (!stateId || row.oldName === row.newName) continue;
      const result = await queryRunner.query(
        `
        UPDATE cities c
        SET name = $3, updated_at = now()
        WHERE c.state_id = $1
          AND c.name = $2
          AND NOT EXISTS (
            SELECT 1 FROM cities c2
            WHERE c2.state_id = c.state_id
              AND c2.name = $3
              AND c2.id <> c.id
          )
        `,
        [stateId, row.oldName, row.newName],
      );
      cityRenames += Number(result?.[1] ?? 0);
    }

    for (const row of mappings.counties ?? []) {
      const stateId = stateNameToId.get(row.stateName);
      if (!stateId || row.oldName === row.newName) continue;
      const result = await queryRunner.query(
        `
        UPDATE counties c
        SET name = $3, updated_at = now()
        WHERE c.state_id = $1
          AND c.name = $2
          AND NOT EXISTS (
            SELECT 1 FROM counties c2
            WHERE c2.state_id = c.state_id
              AND c2.name = $3
              AND c2.id <> c.id
          )
        `,
        [stateId, row.oldName, row.newName],
      );
      countyRenames += Number(result?.[1] ?? 0);
    }

    if (cityRenames > 0 || countyRenames > 0) {
      SeederLogger.log(
        `Applied Google-verified renames (${cityRenames} cities, ${countyRenames} counties).`,
      );
    }
  }

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      SeederLogger.log('Seeding location reference tables...');

      const countryRepo = queryRunner.manager.getRepository(Country);
      const stateRepo = queryRunner.manager.getRepository(State);
      const countyRepo = queryRunner.manager.getRepository(County);
      const cityRepo = queryRunner.manager.getRepository(City);

      let country = await countryRepo.findOne({ where: { code: 'US' } });
      if (!country) {
        country = await countryRepo.save(
          countryRepo.create({ name: 'United States', code: 'US' }),
        );
      }

      const stateRows = readJson<StateSeedRow[]>('us-states.json');
      const stateNameToId = new Map<string, string>();

      for (const row of stateRows) {
        let state = await stateRepo.findOne({
          where: { countryId: country.id, code: row.code },
        });
        if (!state) {
          state = await stateRepo.save(
            stateRepo.create({
              countryId: country.id,
              name: row.name,
              code: row.code,
            }),
          );
        } else if (state.name !== row.name) {
          await stateRepo.update({ id: state.id }, { name: row.name });
        }
        stateNameToId.set(row.name, state.id);
      }

      const countiesByState = readJson<Record<string, string[]>>(
        'us-counties-by-state.json',
      );
      let countyInserts = 0;
      for (const [stateName, counties] of Object.entries(countiesByState)) {
        const stateId = stateNameToId.get(stateName);
        if (!stateId || !counties?.length) continue;

        for (let i = 0; i < counties.length; i += BATCH_SIZE) {
          const batch = counties.slice(i, i + BATCH_SIZE);
          await countyRepo
            .createQueryBuilder()
            .insert()
            .into(County)
            .values(batch.map((name) => ({ stateId, name })))
            .orIgnore()
            .execute();
          countyInserts += batch.length;
        }
      }

      const citiesByState = readJson<Record<string, string[]>>(
        'us-cities-by-state.json',
      );
      let cityInserts = 0;
      for (const [stateName, cities] of Object.entries(citiesByState)) {
        const stateId = stateNameToId.get(stateName);
        if (!stateId || !cities?.length) continue;

        for (let i = 0; i < cities.length; i += BATCH_SIZE) {
          const batch = cities.slice(i, i + BATCH_SIZE);
          await cityRepo
            .createQueryBuilder()
            .insert()
            .into(City)
            .values(batch.map((name) => ({ stateId, name })))
            .orIgnore()
            .execute();
          cityInserts += batch.length;
        }
      }

      await this.applyGoogleVerifiedRenames(queryRunner, stateNameToId);

      await queryRunner.commitTransaction();
      SeederLogger.log(
        `Location reference seed complete (${stateNameToId.size} states, ${countyInserts} counties, ${cityInserts} cities).`,
      );
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding location reference data:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
