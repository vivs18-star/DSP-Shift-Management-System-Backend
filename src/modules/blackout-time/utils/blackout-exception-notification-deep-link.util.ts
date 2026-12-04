const BLACKOUT_EXCEPTION_DEEP_LINK_RE =
  /<!--rg-blackout-exception:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-->/i;

/** Fallback marker so admins with Blackout Times (but not Action Center) can still click. */
export function withBlackoutExceptionDeepLink(
  message: string,
  exceptionRequestId: string,
): string {
  const cleaned = message
    .replace(BLACKOUT_EXCEPTION_DEEP_LINK_RE, '')
    .trimEnd();
  return `${cleaned} <!--rg-blackout-exception:${exceptionRequestId}-->`;
}
