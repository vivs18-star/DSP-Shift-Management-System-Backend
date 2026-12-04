/**
 * Applies google-verified-location-mappings.json to city/county seed JSON files.
 *
 * Run after verify-location-names-google.ts:
 * npx ts-node -r tsconfig-paths/register ./src/scripts/apply-google-location-mappings-to-seed.ts
 */
import * as fs from 'fs';
import * as path from 'path';

type LocationMapping = {
  stateName: string;
  oldName: string;
  newName: string;
};

type MappingFile = {
  cities: LocationMapping[];
  counties: LocationMapping[];
};

const DATA_DIR = path.join(__dirname, '../database/seeder/data');

function applyMappings(
  byState: Record<string, string[]>,
  mappings: LocationMapping[],
  label: string,
): number {
  let applied = 0;
  for (const mapping of mappings) {
    const list = byState[mapping.stateName];
    if (!list) {
      console.warn(`Unknown state for ${label} mapping: ${mapping.stateName}`);
      continue;
    }
    const index = list.indexOf(mapping.oldName);
    if (index === -1) {
      if (list.includes(mapping.newName)) continue;
      console.warn(
        `${label} old name not found: ${mapping.oldName} (${mapping.stateName})`,
      );
      continue;
    }
    if (list.includes(mapping.newName) && mapping.newName !== mapping.oldName) {
      list.splice(index, 1);
    } else {
      list[index] = mapping.newName;
    }
    applied++;
  }
  return applied;
}

function main(): void {
  const mappingsPath = path.join(
    DATA_DIR,
    'google-verified-location-mappings.json',
  );
  const mappings = JSON.parse(
    fs.readFileSync(mappingsPath, 'utf8'),
  ) as MappingFile;

  const citiesPath = path.join(DATA_DIR, 'us-cities-by-state.json');
  const countiesPath = path.join(DATA_DIR, 'us-counties-by-state.json');

  const citiesByState = JSON.parse(
    fs.readFileSync(citiesPath, 'utf8'),
  ) as Record<string, string[]>;
  const countiesByState = JSON.parse(
    fs.readFileSync(countiesPath, 'utf8'),
  ) as Record<string, string[]>;

  const cityUpdates = applyMappings(
    citiesByState,
    mappings.cities ?? [],
    'city',
  );
  const countyUpdates = applyMappings(
    countiesByState,
    mappings.counties ?? [],
    'county',
  );

  fs.writeFileSync(citiesPath, JSON.stringify(citiesByState));
  fs.writeFileSync(countiesPath, JSON.stringify(countiesByState));

  console.log(
    `Updated seed JSON (${cityUpdates} cities, ${countyUpdates} counties).`,
  );
}

main();
