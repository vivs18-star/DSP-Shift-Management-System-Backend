const ACTION_CENTER_DEEP_LINK_RE =
  /<!--rg-action-item:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-->/i;

const ACTION_CENTER_CHANNEL_RE =
  /^ac:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Channel value that survives translation (unlike message body markers). */
export function actionCenterNotificationChannel(actionItemId: string): string {
  return `ac:${actionItemId}`;
}

/** Append a machine-readable action item id marker used as a fallback deep-link. */
export function withActionCenterDeepLink(
  message: string,
  actionItemId: string,
): string {
  const cleaned = stripActionCenterDeepLink(message);
  return `${cleaned} <!--rg-action-item:${actionItemId}-->`;
}

export function stripActionCenterDeepLink(message: string): string {
  return message.replace(ACTION_CENTER_DEEP_LINK_RE, '').trimEnd();
}

export function extractActionItemIdFromMessage(
  message: string | null | undefined,
): string | null {
  if (!message) {
    return null;
  }
  const match = message.match(ACTION_CENTER_DEEP_LINK_RE);
  return match?.[1] ?? null;
}

export function extractActionItemIdFromChannel(
  channel: string | null | undefined,
): string | null {
  if (!channel) {
    return null;
  }
  const match = channel.match(ACTION_CENTER_CHANNEL_RE);
  return match?.[1] ?? null;
}
