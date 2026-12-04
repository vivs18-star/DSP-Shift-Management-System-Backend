export const DSP_APPLICATION_INVITE_EMAIL_TEMPLATE_KEY =
  'DSP_APPLICATION_INVITE';

export const DSP_APPLICATION_INVITE_PLACEHOLDER_KEYS = [
  'applicationUrl',
] as const;

export const DEFAULT_DSP_APPLICATION_INVITE_CTA_LABEL = 'Complete Application';

export const DEFAULT_DSP_APPLICATION_INVITE_SUBJECT =
  'DSP Application — Rever Grand';

export const DEFAULT_DSP_APPLICATION_INVITE_BODY = `You have been invited to fill out the DSP Availability & Skill Set form.

Please use the link below to complete your application:

{{applicationUrl}}

Thank you,
Rever Grand`;

export const collectInvalidDspApplicationInvitePlaceholders = (
  ...templates: Array<string | null | undefined>
): string[] => {
  const allowed = new Set<string>(DSP_APPLICATION_INVITE_PLACEHOLDER_KEYS);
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

export const resolveDspApplicationInviteTemplateText = (
  override: string | null | undefined,
  fallback: string,
): string => {
  const trimmed = override?.trim();
  return trimmed ? trimmed : fallback;
};
