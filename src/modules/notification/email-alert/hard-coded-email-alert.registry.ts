export enum HardCodedEmailAlertKey {
  TIME_CARD_CHANGE_REQUEST = 'TIME_CARD_CHANGE_REQUEST',
  BLACKOUT_EXCEPTION_REQUEST = 'BLACKOUT_EXCEPTION_REQUEST',
}

export interface HardCodedEmailAlertDefinition {
  key: HardCodedEmailAlertKey;
  name: string;
  subject: string;
  body: string;
  /** Label for the call-to-action button rendered next to `resolveUrl`. */
  ctaLabel: string;
}

export const HARD_CODED_EMAIL_ALERTS: Record<
  HardCodedEmailAlertKey,
  HardCodedEmailAlertDefinition
> = {
  [HardCodedEmailAlertKey.TIME_CARD_CHANGE_REQUEST]: {
    key: HardCodedEmailAlertKey.TIME_CARD_CHANGE_REQUEST,
    name: 'Time Card Change Request',
    subject: 'Time Card Adjustment Request Submitted',
    body: `Hello {{name}},

A caregiver has submitted a time card adjustment request that requires your review.

Caregiver: {{requesterName}}
Client: {{clientName}}
Adjustment: {{fieldToChange}}

Please review and resolve this request using the button below.`,
    ctaLabel: 'Resolve Time Card Adjustment',
  },
  [HardCodedEmailAlertKey.BLACKOUT_EXCEPTION_REQUEST]: {
    key: HardCodedEmailAlertKey.BLACKOUT_EXCEPTION_REQUEST,
    name: 'Blackout Clock-In Exception',
    subject: 'Urgent: Blackout Clock-In Exception Request',
    body: `Hello {{name}},

A caregiver has requested an exception to clock in during a blackout window.

Caregiver: {{requesterName}}
Client: {{clientName}}
Blackout: {{blackoutReason}}
Explanation: {{explanation}}

Please Approve or Deny this request using the button below.`,
    ctaLabel: 'Review Blackout Exception',
  },
};

export const HARD_CODED_EMAIL_ALERT_KEYS = Object.values(
  HardCodedEmailAlertKey,
);

export const isHardCodedEmailAlertKey = (
  value: string,
): value is HardCodedEmailAlertKey =>
  HARD_CODED_EMAIL_ALERT_KEYS.includes(value as HardCodedEmailAlertKey);

/** Placeholders allowed in subject/body for each hard-coded alert. */
export const HARD_CODED_EMAIL_ALERT_PLACEHOLDER_KEYS: Record<
  HardCodedEmailAlertKey,
  readonly string[]
> = {
  [HardCodedEmailAlertKey.TIME_CARD_CHANGE_REQUEST]: [
    'name',
    'requesterName',
    'clientName',
    'fieldToChange',
    'shiftDate',
  ],
  [HardCodedEmailAlertKey.BLACKOUT_EXCEPTION_REQUEST]: [
    'name',
    'requesterName',
    'clientName',
    'blackoutReason',
    'explanation',
  ],
};

export const collectInvalidHardCodedPlaceholders = (
  alertKey: HardCodedEmailAlertKey,
  ...templates: Array<string | null | undefined>
): string[] => {
  const allowed = new Set(HARD_CODED_EMAIL_ALERT_PLACEHOLDER_KEYS[alertKey]);
  const invalid = new Set<string>();

  for (const template of templates) {
    if (!template) continue;
    template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, key: string) => {
      const normalizedKey = key.trim();
      if (!allowed.has(normalizedKey)) {
        invalid.add(normalizedKey);
      }
      return match;
    });
  }

  return [...invalid];
};

export const resolveHardCodedTemplateText = (
  override: string | null | undefined,
  fallback: string,
): string => {
  const trimmed = override?.trim();
  return trimmed ? trimmed : fallback;
};
