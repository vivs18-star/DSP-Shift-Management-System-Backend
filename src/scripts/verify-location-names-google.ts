/**
 * Compares location seed names to Google Geocoding API canonical names.
 * Writes google-verified-location-mappings.json (only verified renames).
 *
 * Run: npx ts-node -r tsconfig-paths/register ./src/scripts/verify-location-names-google.ts
 * Requires GOOGLE_TRANSLATE_API_KEY (same key as Places).
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';

const CITY_TYPES = [
  'locality',
  'postal_town',
  'sublocality_level_1',
  'sublocality',
  'administrative_area_level_3',
];

type GeocodeComponent = {
  long_name?: string;
  short_name?: string;
  types?: string[];
};

type GeocodeResponse = {
  status?: string;
  results?: Array<{ address_components?: GeocodeComponent[] }>;
};

type LocationMapping = {
  stateName: string;
  oldName: string;
  newName: string;
};

type MappingOutput = {
  cities: LocationMapping[];
  counties: LocationMapping[];
  generatedAt: string;
  unverifiedCities: Array<{ stateName: string; name: string; reason: string }>;
  unverifiedCounties: Array<{
    stateName: string;
    name: string;
    reason: string;
  }>;
};

const DATA_DIR = path.join(__dirname, '../database/seeder/data');
const DELAY_MS = 120;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pickComponent(
  components: GeocodeComponent[],
  types: string[],
  useShort = false,
): string {
  const match = components.find((component) =>
    component.types?.some((type) => types.includes(type)),
  );
  const value = useShort ? match?.short_name : match?.long_name;
  return value?.trim() ?? '';
}

async function geocodeQuery(
  query: string,
  apiKey: string,
): Promise<GeocodeComponent[] | null> {
  const params = new URLSearchParams({
    address: query,
    key: apiKey,
  });
  const url = `https://maps.googleapis.com/maps/api/geocode/json?${params.toString()}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Geocode HTTP ${response.status}`);
  }
  const data = (await response.json()) as GeocodeResponse;
  if (data.status !== 'OK' || !data.results?.[0]?.address_components) {
    return null;
  }
  return data.results[0].address_components;
}

async function main(): Promise<void> {
  const apiKey = process.env.GOOGLE_TRANSLATE_API_KEY?.trim() ?? '';
  if (!apiKey) {
    throw new Error('GOOGLE_TRANSLATE_API_KEY is required');
  }

  const citiesByState = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, 'us-cities-by-state.json'), 'utf8'),
  ) as Record<string, string[]>;
  const countiesByState = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, 'us-counties-by-state.json'), 'utf8'),
  ) as Record<string, string[]>;

  const output: MappingOutput = {
    cities: [],
    counties: [],
    generatedAt: new Date().toISOString(),
    unverifiedCities: [],
    unverifiedCounties: [],
  };

  for (const [stateName, cities] of Object.entries(citiesByState)) {
    for (const cityName of cities) {
      const trimmed = cityName.trim();
      if (!trimmed) continue;
      try {
        const components = await geocodeQuery(
          `${trimmed}, ${stateName}, USA`,
          apiKey,
        );
        await sleep(DELAY_MS);
        if (!components) {
          output.unverifiedCities.push({
            stateName,
            name: trimmed,
            reason: 'no_geocode_result',
          });
          continue;
        }
        const googleCity = pickComponent(components, CITY_TYPES);
        if (!googleCity) {
          output.unverifiedCities.push({
            stateName,
            name: trimmed,
            reason: 'missing_locality',
          });
          continue;
        }
        if (googleCity !== trimmed) {
          output.cities.push({
            stateName,
            oldName: trimmed,
            newName: googleCity,
          });
        }
      } catch (error) {
        output.unverifiedCities.push({
          stateName,
          name: trimmed,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  for (const [stateName, counties] of Object.entries(countiesByState)) {
    for (const countyName of counties) {
      const trimmed = countyName.trim();
      if (!trimmed) continue;
      try {
        const components = await geocodeQuery(
          `${trimmed}, ${stateName}, USA`,
          apiKey,
        );
        await sleep(DELAY_MS);
        if (!components) {
          output.unverifiedCounties.push({
            stateName,
            name: trimmed,
            reason: 'no_geocode_result',
          });
          continue;
        }
        const googleCounty = pickComponent(components, [
          'administrative_area_level_2',
        ]);
        if (!googleCounty) {
          output.unverifiedCounties.push({
            stateName,
            name: trimmed,
            reason: 'missing_admin_area_level_2',
          });
          continue;
        }
        if (googleCounty !== trimmed) {
          output.counties.push({
            stateName,
            oldName: trimmed,
            newName: googleCounty,
          });
        }
      } catch (error) {
        output.unverifiedCounties.push({
          stateName,
          name: trimmed,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  const outPath = path.join(DATA_DIR, 'google-verified-location-mappings.json');
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(
    `Wrote ${output.cities.length} city and ${output.counties.length} county renames to ${outPath}`,
  );
  console.log(
    `Unverified: ${output.unverifiedCities.length} cities, ${output.unverifiedCounties.length} counties`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
