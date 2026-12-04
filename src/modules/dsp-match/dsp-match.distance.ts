/**
 * Pure helpers for DSP Match distance / county criteria.
 * Labels come from CARE_MILES / CARE_EMERGENCY_DISTANCE system-config seeds.
 */

export type ParsedMileRange =
  | { kind: 'max'; maxMiles: number }
  | { kind: 'unlimited' }
  | { kind: 'depends' }
  | { kind: 'unknown' };

const KM_PER_MILE = 1.609344;
const DISTANCE_EPSILON_MILES = 1e-6;

export function milesFromKm(km: number): number {
  return km / KM_PER_MILE;
}

/** Normalize county labels for comparison ("Multnomah County" -> "multnomah"). */
export function normalizeCountyName(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+county$/i, '')
    .replace(/\s+/g, ' ');
}

const US_STATE_ABBR_TO_NAME: Record<string, string> = {
  AL: 'alabama',
  AK: 'alaska',
  AZ: 'arizona',
  AR: 'arkansas',
  CA: 'california',
  CO: 'colorado',
  CT: 'connecticut',
  DE: 'delaware',
  DC: 'district of columbia',
  FL: 'florida',
  GA: 'georgia',
  HI: 'hawaii',
  ID: 'idaho',
  IL: 'illinois',
  IN: 'indiana',
  IA: 'iowa',
  KS: 'kansas',
  KY: 'kentucky',
  LA: 'louisiana',
  ME: 'maine',
  MD: 'maryland',
  MA: 'massachusetts',
  MI: 'michigan',
  MN: 'minnesota',
  MS: 'mississippi',
  MO: 'missouri',
  MT: 'montana',
  NE: 'nebraska',
  NV: 'nevada',
  NH: 'new hampshire',
  NJ: 'new jersey',
  NM: 'new mexico',
  NY: 'new york',
  NC: 'north carolina',
  ND: 'north dakota',
  OH: 'ohio',
  OK: 'oklahoma',
  OR: 'oregon',
  PA: 'pennsylvania',
  RI: 'rhode island',
  SC: 'south carolina',
  SD: 'south dakota',
  TN: 'tennessee',
  TX: 'texas',
  UT: 'utah',
  VT: 'vermont',
  VA: 'virginia',
  WA: 'washington',
  WV: 'west virginia',
  WI: 'wisconsin',
  WY: 'wyoming',
};

const US_STATE_NAME_TO_ABBR = Object.fromEntries(
  Object.entries(US_STATE_ABBR_TO_NAME).map(([abbr, name]) => [name, abbr]),
);

/** "CA" / "California" / "oregon" -> "california". */
export function normalizeStateName(value: string | null | undefined): string {
  if (!value) return '';
  const trimmed = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  if (trimmed.length === 2) {
    return US_STATE_ABBR_TO_NAME[trimmed.toUpperCase()] ?? trimmed;
  }
  return US_STATE_NAME_TO_ABBR[trimmed] ? trimmed : trimmed;
}

export type ServiceAreaSelection = {
  state?: string | null;
  counties?: Array<string | null | undefined>;
};

/**
 * Match a search address state/county against DSP State & County Selections.
 * Home address is not used. Returns true when the search has no state/county
 * (nothing to filter). Otherwise the DSP must serve that state, or that county.
 */
export function serviceAreaMatches(
  search: { state?: string | null; county?: string | null },
  selections: ServiceAreaSelection[] | null | undefined,
): boolean {
  const searchState = normalizeStateName(search.state);
  const searchCounty = normalizeCountyName(search.county);
  if (!searchState && !searchCounty) return true;

  const entries = (selections ?? []).filter((entry) => {
    return (
      Boolean(normalizeStateName(entry.state)) ||
      (entry.counties ?? []).some((county) =>
        Boolean(normalizeCountyName(county)),
      )
    );
  });
  if (entries.length === 0) return false;

  const stateEntry = searchState
    ? entries.find((entry) => normalizeStateName(entry.state) === searchState)
    : undefined;

  if (stateEntry) {
    const selectedCounties = (stateEntry.counties ?? [])
      .map((county) => normalizeCountyName(county))
      .filter(Boolean);
    if (selectedCounties.length === 0 || !searchCounty) return true;
    return selectedCounties.includes(searchCounty);
  }

  if (searchCounty) {
    return entries.some((entry) =>
      (entry.counties ?? []).some(
        (county) => normalizeCountyName(county) === searchCounty,
      ),
    );
  }

  return false;
}

/**
 * Service-area selections to match a DSP against. Uses the DSP's
 * State & County Selections (`stateCounties`). Legacy DSP records saved before
 * that JSON existed only carry the flattened `state` / `county` text columns;
 * fall back to those instead of silently excluding the DSP.
 */
export function dspServiceAreaSelections(input: {
  state?: string | null;
  county?: string | null;
  stateCounties?: ServiceAreaSelection[] | null;
}): ServiceAreaSelection[] {
  const selections = (input.stateCounties ?? []).filter(
    (entry) =>
      Boolean(normalizeStateName(entry?.state)) ||
      (entry?.counties ?? []).some((county) =>
        Boolean(normalizeCountyName(county)),
      ),
  );
  if (selections.length > 0) return selections;

  const counties = (input.county ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const states = (input.state ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (states.length === 0) {
    return counties.length ? [{ state: null, counties }] : [];
  }
  return states.map((state) => ({ state, counties }));
}

const ADDRESS_TOKEN_ABBREVIATIONS = new Map<string, string>([
  ['street', 'st'],
  ['str', 'st'],
  ['avenue', 'ave'],
  ['av', 'ave'],
  ['road', 'rd'],
  ['drive', 'dr'],
  ['boulevard', 'blvd'],
  ['lane', 'ln'],
  ['court', 'ct'],
  ['place', 'pl'],
  ['terrace', 'ter'],
  ['circle', 'cir'],
  ['parkway', 'pkwy'],
  ['highway', 'hwy'],
  ['square', 'sq'],
  ['trail', 'trl'],
  ['north', 'n'],
  ['south', 's'],
  ['east', 'e'],
  ['west', 'w'],
  ['northeast', 'ne'],
  ['northwest', 'nw'],
  ['southeast', 'se'],
  ['southwest', 'sw'],
  ['apartment', 'apt'],
  ['suite', 'ste'],
]);

const STATE_NAMES_LONGEST_FIRST = Object.keys(US_STATE_NAME_TO_ABBR).sort(
  (a, b) => b.length - a.length,
);

/**
 * Canonical form of a US address for equality checks:
 * "123 Test Street, Galena, Ohio 43021" and "123 Test St, Galena, OH 43021, USA"
 * both become "123 test st galena oh 43021".
 */
export function normalizeAddressForComparison(
  value: string | null | undefined,
): string {
  if (!value?.trim()) return '';
  const cleaned = value
    .toLowerCase()
    .replace(/[.,#]/g, ' ')
    .replace(/\s+/g, ' ');
  let text = ` ${cleaned} `;
  for (const name of STATE_NAMES_LONGEST_FIRST) {
    text = text.split(` ${name} `).join(` ${US_STATE_NAME_TO_ABBR[name]} `);
  }

  const tokens = text
    .split(' ')
    .filter(Boolean)
    .map((token) => token.replace(/^(\d{5})-\d{4}$/, '$1'))
    .map((token) => ADDRESS_TOKEN_ABBREVIATIONS.get(token) ?? token);

  for (;;) {
    const last = tokens[tokens.length - 1];
    if (last === 'usa' || last === 'us' || last === 'america') {
      tokens.pop();
      continue;
    }
    if (
      last === 'states' &&
      tokens[tokens.length - 2] === 'united' &&
      tokens.length > 2
    ) {
      tokens.splice(-2, 2);
      continue;
    }
    break;
  }

  return tokens.join(' ').toLowerCase();
}

function extractZip(value: string): string | null {
  const matches = value.match(/\b\d{5}(?:-\d{4})?\b/g);
  if (!matches?.length) return null;
  return matches[matches.length - 1].slice(0, 5);
}

/**
 * Whether two free-text addresses describe the same place. True when the
 * normalized addresses are equal, or when the street line and ZIP agree.
 * Used so a DSP living at the searched address is always 0 miles away, even
 * if the second geocoder lookup fails or lands on a different point.
 */
export function addressesLikelySame(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const normA = normalizeAddressForComparison(a);
  const normB = normalizeAddressForComparison(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const zipA = extractZip(a ?? '');
  const zipB = extractZip(b ?? '');
  if (!zipA || !zipB || zipA !== zipB) return false;

  const streetA = normalizeAddressForComparison((a ?? '').split(',')[0]);
  const streetB = normalizeAddressForComparison((b ?? '').split(',')[0]);
  if (!streetA || !streetB || !/^\d/.test(streetA)) return false;
  return streetA === streetB;
}

export function parseMileRangeLabel(
  label: string | null | undefined,
): ParsedMileRange {
  if (!label?.trim()) return { kind: 'unknown' };
  const normalized = label.trim().toLowerCase().replace(/\s+/g, ' ');

  if (normalized === 'depends') return { kind: 'depends' };
  if (
    normalized.includes('greater than') ||
    normalized === '>15' ||
    normalized === '15+'
  ) {
    return { kind: 'unlimited' };
  }

  const rangeMatch = normalized.match(/^(\d+)\s*-\s*(\d+)$/);
  if (rangeMatch) {
    const max = Number(rangeMatch[2]);
    if (Number.isFinite(max) && max > 0) {
      return { kind: 'max', maxMiles: max };
    }
  }

  const single = Number(normalized);
  if (Number.isFinite(single) && single > 0) {
    return { kind: 'max', maxMiles: single };
  }

  return { kind: 'unknown' };
}

/**
 * Whether a candidate's selected mile/emergency-distance option covers
 * the computed distance in miles from the search address.
 *
 * - Range labels like "1-5" / "6-10" / "11-15": distance must be <= max
 * - "Greater than 15" / "Greater Than 15": treated as willing for any distance
 * - "Depends": included (ambiguous willingness)
 */
export function distanceWithinRange(
  distanceMiles: number,
  label: string | null | undefined,
): boolean {
  if (!Number.isFinite(distanceMiles) || distanceMiles < 0) return false;
  const parsed = parseMileRangeLabel(label);
  switch (parsed.kind) {
    case 'max':
      // Inclusive, with a small tolerance for floating-point haversine noise.
      return distanceMiles <= parsed.maxMiles + DISTANCE_EPSILON_MILES;
    case 'unlimited':
    case 'depends':
      return true;
    default:
      return false;
  }
}

export function countiesMatch(
  searchCounty: string | null | undefined,
  candidateCounties: Array<string | null | undefined>,
): boolean {
  const target = normalizeCountyName(searchCounty);
  if (!target) return false;
  return candidateCounties.some((county) => {
    const normalized = normalizeCountyName(county);
    return normalized.length > 0 && normalized === target;
  });
}

/** Flatten DSP stateCounties JSON + legacy county CSV into a county name list. */
export function collectDspCountyNames(input: {
  county?: string | null;
  stateCounties?: Array<{ state?: string; counties?: string[] }> | null;
}): string[] {
  const names: string[] = [];
  for (const entry of input.stateCounties ?? []) {
    for (const county of entry.counties ?? []) {
      if (county?.trim()) names.push(county);
    }
  }
  if (input.county?.trim()) {
    for (const part of input.county.split(',')) {
      if (part.trim()) names.push(part.trim());
    }
  }
  return names;
}
