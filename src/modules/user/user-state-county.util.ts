import { UserStateCounty } from './dto/user-state-county.dto';

export function normalizeUserStateCounties(
  entries: UserStateCounty[] | null | undefined,
): UserStateCounty[] | null {
  if (!entries?.length) {
    return null;
  }

  const seen = new Set<string>();
  const normalized: UserStateCounty[] = [];

  for (const entry of entries) {
    const state = entry.state?.trim();
    if (!state) continue;

    const key = state.toLowerCase();
    if (seen.has(key)) continue;

    const counties = Array.from(
      new Set(
        (entry.counties ?? [])
          .map((county) => county?.trim())
          .filter((county): county is string => Boolean(county)),
      ),
    );

    seen.add(key);
    normalized.push({ state, counties });
  }

  return normalized.length > 0 ? normalized : null;
}

export function flattenUserStateCounties(
  entries: UserStateCounty[] | null | undefined,
): { state: string | null; county: string | null } {
  const normalized = normalizeUserStateCounties(entries);
  if (!normalized?.length) {
    return { state: null, county: null };
  }

  return {
    state: normalized.map((entry) => entry.state).join(', '),
    county: normalized.flatMap((entry) => entry.counties).join(', '),
  };
}

export function resolveUserLocationFields(input: {
  state?: string | null;
  county?: string | null;
  stateCounties?: UserStateCounty[] | null;
}): {
  state: string | null;
  county: string | null;
  stateCounties: UserStateCounty[] | null;
} {
  const normalized = normalizeUserStateCounties(input.stateCounties);
  const addressState = input.state?.trim() || null;
  const addressCounty = input.county?.trim() || null;

  if (normalized) {
    const legacyFlat = flattenUserStateCounties(normalized);
    if (addressState) {
      return {
        stateCounties: normalized,
        state: addressState,
        county: addressCounty,
      };
    }
    return {
      stateCounties: normalized,
      state: legacyFlat.state,
      county: legacyFlat.county,
    };
  }

  if (!addressState) {
    return { state: null, county: null, stateCounties: null };
  }

  return {
    state: addressState,
    county: addressCounty,
    stateCounties: addressCounty
      ? [{ state: addressState, counties: [addressCounty] }]
      : null,
  };
}
