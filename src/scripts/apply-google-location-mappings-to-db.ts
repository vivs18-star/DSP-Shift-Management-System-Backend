/**
 * Applies google-verified-location-mappings.json to the live database.
 * Use when migrations already ran with an empty mappings file, or after adding new mappings.
 *
 * Run: npx ts-node -r tsconfig-paths/register ./src/scripts/apply-google-location-mappings-to-db.ts
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import AppDataSource from '@config/type-orm/type-orm.config';

type LocationMapping = {
  stateName: string;
  oldName: string;
  newName: string;
};

type MappingFile = {
  cities?: LocationMapping[];
  counties?: LocationMapping[];
};

const mappingsPath = path.join(
  __dirname,
  '../database/seeder/data/google-verified-location-mappings.json',
);

async function renameCity(mapping: LocationMapping): Promise<number> {
  const result = await AppDataSource.query(
    `
    UPDATE cities c
    SET name = $3, updated_at = now()
    FROM states s
    WHERE c.state_id = s.id
      AND s.name = $1
      AND c.name = $2
      AND NOT EXISTS (
        SELECT 1 FROM cities c2
        WHERE c2.state_id = c.state_id
          AND c2.name = $3
          AND c2.id <> c.id
      )
    `,
    [mapping.stateName, mapping.oldName, mapping.newName],
  );
  return Number(result?.[1] ?? 0);
}

async function renameCounty(mapping: LocationMapping): Promise<number> {
  const result = await AppDataSource.query(
    `
    UPDATE counties c
    SET name = $3, updated_at = now()
    FROM states s
    WHERE c.state_id = s.id
      AND s.name = $1
      AND c.name = $2
      AND NOT EXISTS (
        SELECT 1 FROM counties c2
        WHERE c2.state_id = c.state_id
          AND c2.name = $3
          AND c2.id <> c.id
      )
    `,
    [mapping.stateName, mapping.oldName, mapping.newName],
  );
  return Number(result?.[1] ?? 0);
}

async function main(): Promise<void> {
  if (!fs.existsSync(mappingsPath)) {
    throw new Error(`Missing ${mappingsPath}`);
  }
  const mappings = JSON.parse(
    fs.readFileSync(mappingsPath, 'utf8'),
  ) as MappingFile;

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  let cityUpdates = 0;
  let countyUpdates = 0;

  for (const row of mappings.cities ?? []) {
    if (row.oldName === row.newName) continue;
    const count = await renameCity(row);
    cityUpdates += count;
    if (count > 0) {
      console.log(
        `City: ${row.stateName} "${row.oldName}" → "${row.newName}" (${count} row)`,
      );
    }
  }

  for (const row of mappings.counties ?? []) {
    if (row.oldName === row.newName) continue;
    const count = await renameCounty(row);
    countyUpdates += count;
    if (count > 0) {
      console.log(
        `County: ${row.stateName} "${row.oldName}" → "${row.newName}" (${count} row)`,
      );
    }
  }

  console.log(
    `Done. Updated ${cityUpdates} cities, ${countyUpdates} counties.`,
  );
  await AppDataSource.destroy();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
