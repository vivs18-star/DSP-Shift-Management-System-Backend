const FORM_TEMPLATE_DEEP_LINK_RE =
  /<!--rg-form-template:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-->/i;

/** Channel value used to open a form assigned to the notification recipient. */
export function formNotificationChannel(templateId: string): string {
  return `form:${templateId}`;
}

export function stripFormTemplateDeepLink(message: string): string {
  return message.replace(FORM_TEMPLATE_DEEP_LINK_RE, '').trimEnd();
}

function formatDisplayName(
  firstName?: string | null,
  lastName?: string | null,
): string | undefined {
  const name = `${firstName ?? ''} ${lastName ?? ''}`.trim();
  return name || undefined;
}

/** User-visible copy for FORM_ASSIGNED notifications (no template id). */
export function buildFormAssignedNotificationMessage(
  formName: string,
  options?: { clientName?: string | null },
): string {
  const label = formName.trim() || 'A form';
  const clientName = options?.clientName?.trim();
  if (clientName) {
    return `"${label}" is available for you to complete for ${clientName}.`;
  }
  return `"${label}" is available for you to complete.`;
}

export function formatPersonDisplayName(
  firstName?: string | null,
  lastName?: string | null,
): string | undefined {
  return formatDisplayName(firstName, lastName);
}

/** Append a translation-safe fallback marker for the assigned form. */
export function withFormDeepLink(message: string, templateId: string): string {
  const cleaned = stripFormTemplateDeepLink(message);
  return `${cleaned} <!--rg-form-template:${templateId}-->`;
}
