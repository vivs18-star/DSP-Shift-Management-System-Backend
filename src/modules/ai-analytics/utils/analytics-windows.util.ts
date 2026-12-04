export type AnalyticsTimeWindow =
  | 'today'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month';

export type DateWindow = {
  start: Date;
  end: Date;
};

export function buildAnalyticsWindows(now = new Date()): Record<
  AnalyticsTimeWindow,
  DateWindow
> {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const weekStart = new Date(now);
  const day = weekStart.getDay();
  const diff = day === 0 ? 6 : day - 1;
  weekStart.setDate(weekStart.getDate() - diff);
  weekStart.setHours(0, 0, 0, 0);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  monthStart.setHours(0, 0, 0, 0);

  const lastWeekEnd = new Date(weekStart);
  lastWeekEnd.setDate(lastWeekEnd.getDate() - 1);
  lastWeekEnd.setHours(23, 59, 59, 999);

  const lastWeekStart = new Date(lastWeekEnd);
  const lastWeekDay = lastWeekStart.getDay();
  const lastWeekDiff = lastWeekDay === 0 ? 6 : lastWeekDay - 1;
  lastWeekStart.setDate(lastWeekStart.getDate() - lastWeekDiff);
  lastWeekStart.setHours(0, 0, 0, 0);

  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  lastMonthStart.setHours(0, 0, 0, 0);
  const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
  lastMonthEnd.setHours(23, 59, 59, 999);

  return {
    today: { start: todayStart, end },
    this_week: { start: weekStart, end },
    last_week: { start: lastWeekStart, end: lastWeekEnd },
    this_month: { start: monthStart, end },
    last_month: { start: lastMonthStart, end: lastMonthEnd },
  };
}

export function resolveAnalyticsWindow(
  value?: string,
): AnalyticsTimeWindow {
  if (value === 'today') return 'today';
  if (value === 'this_month') return 'this_month';
  if (value === 'last_month') return 'last_month';
  if (value === 'last_week') return 'last_week';
  return 'this_week';
}

/** Human-readable range label for admin-facing analytics copy (e.g. "September 1–7"). */
export function formatWindowRange(start: Date, end: Date): string {
  const sameDay = start.toDateString() === end.toDateString();
  if (sameDay) {
    return start.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }

  const sameMonth =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth();

  if (sameMonth) {
    const month = start.toLocaleDateString('en-US', { month: 'long' });
    return `${month} ${start.getDate()}–${end.getDate()}`;
  }

  const startLabel = start.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
  });
  const endLabel = end.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  return `${startLabel}–${endLabel}`;
}

export function windowDateLabel(windowKey: AnalyticsTimeWindow): string {
  if (windowKey === 'today') return 'Today';
  if (windowKey === 'this_week') return 'This week';
  if (windowKey === 'last_week') return 'Last week';
  if (windowKey === 'last_month') return 'Last month';
  return 'This month';
}

export type ScheduleDayWindow = {
  start: Date;
  end: Date;
  isoDate: string;
  dateLabel: string;
};

/** Resolve a calendar day for scheduled-shift queries (today, tomorrow, or YYYY-MM-DD). */
export function resolveScheduleDay(args: {
  date?: string;
  relative?: string;
  now?: Date;
}): ScheduleDayWindow {
  const now = args.now ?? new Date();
  let target = new Date(now);

  const dateArg = (args.date ?? '').trim();
  const relative = (args.relative ?? '').trim().toLowerCase();

  if (/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) {
    const [year, month, day] = dateArg.split('-').map(Number);
    target = new Date(year, month - 1, day);
  } else if (relative === 'tomorrow') {
    target.setDate(target.getDate() + 1);
  } else if (relative === 'yesterday') {
    target.setDate(target.getDate() - 1);
  }

  const start = new Date(target);
  start.setHours(0, 0, 0, 0);
  const end = new Date(target);
  end.setHours(23, 59, 59, 999);

  const isoDate = [
    start.getFullYear(),
    String(start.getMonth() + 1).padStart(2, '0'),
    String(start.getDate()).padStart(2, '0'),
  ].join('-');

  let dateLabel = isoDate;
  if (relative === 'tomorrow') dateLabel = 'Tomorrow';
  else if (relative === 'yesterday') dateLabel = 'Yesterday';
  else if (relative === 'today' || (!relative && !dateArg)) dateLabel = 'Today';

  return { start, end, isoDate, dateLabel };
}

export function buildUpcomingDays(
  days = 7,
  now = new Date(),
): ScheduleDayWindow[] {
  const count = Math.min(Math.max(days, 1), 14);
  return Array.from({ length: count }, (_, index) => {
    const target = new Date(now);
    target.setDate(target.getDate() + index);
    return resolveScheduleDay({
      date: [
        target.getFullYear(),
        String(target.getMonth() + 1).padStart(2, '0'),
        String(target.getDate()).padStart(2, '0'),
      ].join('-'),
      now,
    });
  });
}
