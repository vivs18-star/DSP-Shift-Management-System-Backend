import { BadRequestException } from '@nestjs/common';
import {
  ABOUT_ME_MAX,
  CARE_WEEKDAYS,
  CareAvailabilityCategory,
  CareWeekday,
  EXPLANATION_MAX,
  SINGLE_SELECT_CARE_CATEGORIES,
  isCareAvailabilityCategory,
} from './care-availability.constants';

export type CareConfigRef = {
  id: string;
  orgId: string;
  category: string;
  label: string;
  deletedAt: Date | null;
};

export type CareSelectionInput = {
  systemConfigId: string;
  weekday?: string | null;
  explanation?: string | null;
};

export type NormalizedCareSelection = {
  systemConfigId: string;
  category: CareAvailabilityCategory;
  label: string;
  weekday: CareWeekday | null;
  explanation: string | null;
  retired: boolean;
};

export type NormalizeCareResult =
  | { ok: true; aboutMe: string | null; selections: NormalizedCareSelection[] }
  | { ok: false; message: string };

const WEEKDAY_SET = new Set<string>(CARE_WEEKDAYS);

function explanationForLabel(
  label: string,
  explanation: string | null | undefined,
): { ok: true; value: string | null } | { ok: false; message: string } {
  const trimmedLabel = label.trim();
  const allows = trimmedLabel === 'Depends' || trimmedLabel === 'Other';
  if (!allows) return { ok: true, value: null };
  const text = (explanation ?? '').trim();
  if (!text) return { ok: true, value: null };
  if (text.length > EXPLANATION_MAX) {
    return { ok: false, message: 'Explanation is too long' };
  }
  return { ok: true, value: text };
}

export function normalizeCareAvailability(input: {
  orgId: string;
  oisCertification: boolean;
  aboutMe: string | null | undefined;
  existingConfigIds: string[];
  configs: CareConfigRef[];
  selections: CareSelectionInput[];
}): NormalizeCareResult {
  const aboutMe = (input.aboutMe ?? '').trim();
  if (aboutMe.length > ABOUT_ME_MAX) {
    return { ok: false, message: 'About Me is too long' };
  }

  const byId = new Map(input.configs.map((config) => [config.id, config]));
  const existing = new Set(input.existingConfigIds);
  const normalized: NormalizedCareSelection[] = [];
  const seen = new Set<string>();

  for (const selection of input.selections) {
    const config = byId.get(selection.systemConfigId);
    if (!config || config.orgId !== input.orgId) {
      return { ok: false, message: 'Unknown care option' };
    }
    if (!isCareAvailabilityCategory(config.category)) {
      return { ok: false, message: 'Unknown care option' };
    }
    if (
      config.category === 'CARE_OIS_LEVEL' &&
      input.oisCertification === false
    ) {
      continue;
    }
    if (config.deletedAt && !existing.has(config.id)) {
      return { ok: false, message: 'That option is no longer available' };
    }

    const isTimeRange = config.category === 'CARE_TIME_RANGE';
    const weekday = selection.weekday ?? null;
    if (isTimeRange) {
      if (!weekday || !WEEKDAY_SET.has(weekday)) {
        return { ok: false, message: 'Each time range needs a weekday' };
      }
    } else if (weekday) {
      return { ok: false, message: 'Only availability choices use a weekday' };
    }

    const key = `${config.id}:${weekday ?? ''}`;
    if (seen.has(key)) {
      return { ok: false, message: 'Duplicate care option' };
    }
    seen.add(key);

    const explanation = explanationForLabel(
      config.label,
      selection.explanation,
    );
    if (!explanation.ok) return explanation;

    normalized.push({
      systemConfigId: config.id,
      category: config.category,
      label: config.label,
      weekday: isTimeRange ? (weekday as CareWeekday) : null,
      explanation: explanation.value,
      retired: Boolean(config.deletedAt),
    });
  }

  for (const category of SINGLE_SELECT_CARE_CATEGORIES) {
    const count = normalized.filter((row) => row.category === category).length;
    if (count > 1) {
      return { ok: false, message: 'That list only allows one choice' };
    }
  }

  return {
    ok: true,
    aboutMe: aboutMe.length > 0 ? aboutMe : null,
    selections: normalized,
  };
}

export async function writeCareAfterUserCreate(
  deps: {
    replace: (
      userId: string,
      careAvailability: Record<string, unknown>,
    ) => Promise<void>;
    removeUser: (userId: string) => Promise<void>;
  },
  args: {
    userId: string | null;
    roleSlug: string;
    careAvailability?: Record<string, unknown> | null;
  },
): Promise<void> {
  if (!args.userId || !args.careAvailability) return;
  if (args.roleSlug !== 'DSP') {
    throw new BadRequestException('Care availability is only for DSPs');
  }
  try {
    await deps.replace(args.userId, args.careAvailability);
  } catch (error) {
    try {
      await deps.removeUser(args.userId);
    } catch {
      // Best-effort cleanup; surface the original care-write error below.
    }
    throw error;
  }
}
