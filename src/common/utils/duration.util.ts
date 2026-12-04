export function formatDurationFromMinutes(totalMinutes: number): string {
  const minutes = Math.max(0, Math.floor(totalMinutes));

  if (minutes < 60) {
    return `${minutes} min`;
  }

  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const mins = minutes % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);

  return parts.join(' ');
}

export function buildShiftRunningMessage(
  clientName: string,
  elapsedMinutes: number,
): string {
  const name = clientName.trim() || 'your client';
  const duration = formatDurationFromMinutes(elapsedMinutes);
  return `Your shift with ${name} has been running for ${duration}.`;
}

const LONG_SHIFT_THRESHOLD_MINUTES = 17 * 60;
const LONG_SHIFT_INTERVAL_MINUTES = 15;

export function shouldFireLongShiftAlert(
  elapsedMinutes: number,
  runningAlertCount: number,
): boolean {
  if (elapsedMinutes < LONG_SHIFT_THRESHOLD_MINUTES) return false;
  const expectedCount =
    Math.floor(
      (elapsedMinutes - LONG_SHIFT_THRESHOLD_MINUTES) /
        LONG_SHIFT_INTERVAL_MINUTES,
    ) + 1;
  return expectedCount > runningAlertCount;
}

export function buildLongShiftClockOutMessage(
  clientName: string,
  elapsedMinutes: number,
): string {
  const name = clientName.trim() || 'your client';
  const duration = formatDurationFromMinutes(elapsedMinutes);
  return `Your shift with ${name} has been running for ${duration}. Please clock out.`;
}
