import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import vm from 'vm';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const frontendConstants = path.join(
  repoRoot,
  'RiverGrandFrontend/src/constants',
);

function extractConstObject(source, constName) {
  const marker = `export const ${constName}`;
  const start = source.indexOf(marker);
  if (start < 0) throw new Error(`${constName} not found`);
  const eq = source.indexOf('=', start);
  const braceStart = source.indexOf('{', eq);
  if (braceStart < 0) throw new Error(`${constName} object start not found`);

  let depth = 0;
  let end = -1;
  for (let i = braceStart; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) throw new Error(`${constName} object end not found`);
  const literal = source.slice(braceStart, end + 1);
  return vm.runInNewContext(`(${literal})`);
}

function extractStateOptions(source) {
  const match = source.match(
    /export const US_STATE_OPTIONS = (\[[\s\S]*?\]) as const;/,
  );
  if (!match) throw new Error('US_STATE_OPTIONS not found');
  return vm.runInNewContext(match[1]);
}

const usLocationPath = path.join(frontendConstants, 'usLocationData.ts');
const usLocationSource = fs.readFileSync(usLocationPath, 'utf8');

const US_STATE_OPTIONS = extractStateOptions(usLocationSource);
const US_COUNTIES_BY_STATE = extractConstObject(
  usLocationSource,
  'US_COUNTIES_BY_STATE',
);

const outDir = path.join(__dirname, '../src/database/seeder/data');
const citiesJsonPath = path.join(outDir, 'us-cities-by-state.json');
if (!fs.existsSync(citiesJsonPath)) {
  throw new Error(
    `Missing ${citiesJsonPath}. Cities are no longer extracted from frontend; keep committed JSON or restore from backup.`,
  );
}
const US_CITIES_BY_STATE = JSON.parse(fs.readFileSync(citiesJsonPath, 'utf8'));

const STATE_ABBR_TO_NAME = {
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

fs.writeFileSync(path.join(outDir, 'us-states.json'), JSON.stringify(states));
fs.writeFileSync(
  path.join(outDir, 'us-counties-by-state.json'),
  JSON.stringify(US_COUNTIES_BY_STATE),
);
fs.writeFileSync(
  path.join(outDir, 'us-cities-by-state.json'),
  JSON.stringify(US_CITIES_BY_STATE),
);

console.log(`Wrote seed JSON (${states.length} states) to ${outDir}`);
