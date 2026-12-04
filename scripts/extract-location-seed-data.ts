/**
 * Builds JSON seed files from frontend location constants.
 * Run: npx ts-node -r tsconfig-paths/register ./scripts/extract-location-seed-data.ts
 */
import * as fs from 'fs';
import * as path from 'path';

const repoRoot = path.resolve(__dirname, '../..');
const frontendConstants = path.join(
  repoRoot,
  'RiverGrandFrontend/src/constants',
);

function loadModuleExport<T>(filePath: string, exportName: string): T {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require(filePath) as Record<string, T>;
  const value = mod[exportName];
  if (value === undefined) {
    throw new Error(`Missing export ${exportName} in ${filePath}`);
  }
  return value;
}

type StateOption = { label: string; value: string };

const US_STATE_OPTIONS = loadModuleExport<StateOption[]>(
  path.join(frontendConstants, 'usLocationData.ts'),
  'US_STATE_OPTIONS',
);

const US_COUNTIES_BY_STATE = loadModuleExport<
  Record<string, readonly string[]>
>(path.join(frontendConstants, 'usLocationData.ts'), 'US_COUNTIES_BY_STATE');

const outDir = path.join(__dirname, '../src/database/seeder/data');
const citiesJsonPath = path.join(outDir, 'us-cities-by-state.json');
if (!fs.existsSync(citiesJsonPath)) {
  throw new Error(
    `Missing ${citiesJsonPath}. Cities are no longer extracted from frontend; keep committed JSON or restore from backup.`,
  );
}
const US_CITIES_BY_STATE = JSON.parse(
  fs.readFileSync(citiesJsonPath, 'utf8'),
) as Record<string, readonly string[]>;

const STATE_ABBR_TO_NAME: Record<string, string> = {
  AL: 'Alabama',
  AK: 'Alaska',
  AS: 'American Samoa',
  AZ: 'Arizona',
  AR: 'Arkansas',
  CA: 'California',
  CO: 'Colorado',
  CT: 'Connecticut',
  DE: 'Delaware',
  DC: 'District Of Columbia',
  FL: 'Florida',
  GA: 'Georgia',
  GU: 'Guam',
  HI: 'Hawaii',
  ID: 'Idaho',
  IL: 'Illinois',
  IN: 'Indiana',
  IA: 'Iowa',
  KS: 'Kansas',
  KY: 'Kentucky',
  LA: 'Louisiana',
  ME: 'Maine',
  MD: 'Maryland',
  MA: 'Massachusetts',
  MI: 'Michigan',
  MN: 'Minnesota',
  MS: 'Mississippi',
  MO: 'Missouri',
  MT: 'Montana',
  NE: 'Nebraska',
  NV: 'Nevada',
  NH: 'New Hampshire',
  NJ: 'New Jersey',
  NM: 'New Mexico',
  NY: 'New York',
  NC: 'North Carolina',
  ND: 'North Dakota',
  MP: 'Northern Mariana Islands',
  OH: 'Ohio',
  OK: 'Oklahoma',
  OR: 'Oregon',
  PA: 'Pennsylvania',
  PR: 'Puerto Rico',
  RI: 'Rhode Island',
  SC: 'South Carolina',
  SD: 'South Dakota',
  TN: 'Tennessee',
  TX: 'Texas',
  UT: 'Utah',
  VT: 'Vermont',
  VI: 'Virgin Islands',
  VA: 'Virginia',
  WA: 'Washington',
  WV: 'West Virginia',
  WI: 'Wisconsin',
  WY: 'Wyoming',
};

const nameToCode = Object.fromEntries(
  Object.entries(STATE_ABBR_TO_NAME).map(([code, name]) => [name, code]),
);

const states = US_STATE_OPTIONS.map((opt) => ({
  name: opt.value,
  code: nameToCode[opt.value] ?? opt.value.slice(0, 2).toUpperCase(),
}));

fs.mkdirSync(outDir, { recursive: true });

fs.writeFileSync(
  path.join(outDir, 'us-states.json'),
  JSON.stringify(states, null, 0),
);
fs.writeFileSync(
  path.join(outDir, 'us-counties-by-state.json'),
  JSON.stringify(US_COUNTIES_BY_STATE, null, 0),
);
fs.writeFileSync(
  path.join(outDir, 'us-cities-by-state.json'),
  JSON.stringify(US_CITIES_BY_STATE, null, 0),
);

console.log(
  `Wrote seed JSON (${states.length} states) to ${path.relative(repoRoot, outDir)}`,
);
