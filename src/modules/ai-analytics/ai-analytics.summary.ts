export type OperationalRiskLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export type ExecutiveKpi = {
  id: string;
  label: string;
  value: string;
  hint?: string;
  tone: 'neutral' | 'positive' | 'warning' | 'critical';
};

export type ProactiveInsight = {
  id: string;
  severity: 'info' | 'opportunity' | 'warning' | 'high' | 'critical';
  title: string;
  body: string;
};

export type AiAnalyticsSummaryPayload = {
  headline: string;
  kpis: ExecutiveKpi[];
  insights: ProactiveInsight[];
  operational_health: OperationalRiskLevel;
  operational_health_reason: string;
  generated_at: string;
};

const toNumber = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const deriveOperationalRisk = (input: {
  openIncidents: number;
  aiQueue: number;
  docBacklog: number;
  openTickets: number;
  criticalTickets: number;
  openActions: number;
}): { level: OperationalRiskLevel; reason: string } => {
  const {
    openIncidents,
    aiQueue,
    docBacklog,
    openTickets,
    criticalTickets,
    openActions,
  } = input;

  if (openIncidents >= 5 || criticalTickets >= 5 || docBacklog >= 40) {
    return {
      level: 'Critical',
      reason:
        'Critical incidents, support tickets, or documentation backlog are elevated.',
    };
  }
  if (openIncidents >= 2 || criticalTickets >= 2 || docBacklog >= 15 || openActions >= 30) {
    return {
      level: 'High',
      reason: 'Multiple operational backlogs need attention this week.',
    };
  }
  if (aiQueue >= 20 || openTickets >= 10 || docBacklog >= 5) {
    return {
      level: 'Medium',
      reason: 'Moderate queue or backlog volume detected.',
    };
  }
  return {
    level: 'Low',
    reason: 'Operational indicators are within normal range.',
  };
};

export const buildAnalyticsSummary = (input: {
  dashboard: Record<string, unknown>;
  aiAssist: Record<string, unknown>;
  docBacklog: Record<string, unknown>;
  actionCenter: Record<string, unknown>;
  supportTickets: Record<string, unknown>;
  runningShifts: Record<string, unknown>;
}): AiAnalyticsSummaryPayload => {
  const { dashboard, aiAssist, docBacklog, actionCenter, supportTickets, runningShifts } =
    input;

  const incompleteDocs = toNumber(docBacklog.incomplete_documentation);
  const inReview = toNumber(docBacklog.in_review);
  const openActions = toNumber(actionCenter.open_total);
  const openTickets = toNumber(supportTickets.open_total);
  const criticalTickets = toNumber(supportTickets.critical_open);
  const openIncidents = toNumber(aiAssist.openIncidents);
  const aiQueue = toNumber(aiAssist.queueSize);

  const { level, reason } = deriveOperationalRisk({
    openIncidents,
    aiQueue,
    docBacklog: incompleteDocs + inReview,
    openTickets,
    criticalTickets,
    openActions,
  });

  const kpis: ExecutiveKpi[] = [
    {
      id: 'active_dsps',
      label: 'Active DSPs on shift',
      value: String(dashboard.activeDSPs ?? 0),
      tone: 'neutral',
    },
    {
      id: 'active_clients',
      label: 'Active clients on shift',
      value: String(dashboard.activeClients ?? 0),
      tone: 'neutral',
    },
    {
      id: 'running_shifts',
      label: 'Running shifts',
      value: String(runningShifts.running ?? 0),
      tone: 'neutral',
    },
    {
      id: 'ai_queue',
      label: 'AI Assist queue',
      value: String(aiQueue),
      tone: aiQueue >= 20 ? 'warning' : 'neutral',
    },
    {
      id: 'open_incidents',
      label: 'Open AI incidents',
      value: String(openIncidents),
      tone: openIncidents >= 2 ? 'critical' : 'neutral',
    },
    {
      id: 'doc_backlog',
      label: 'Documentation backlog',
      value: String(incompleteDocs + inReview),
      tone: incompleteDocs + inReview >= 10 ? 'warning' : 'neutral',
    },
    {
      id: 'open_actions',
      label: 'Open action items',
      value: String(openActions),
      tone: openActions >= 20 ? 'warning' : 'neutral',
    },
    {
      id: 'open_tickets',
      label: 'Open support tickets',
      value: String(openTickets),
      tone: criticalTickets >= 1 ? 'warning' : 'neutral',
    },
  ];

  const insights: ProactiveInsight[] = [];

  if (incompleteDocs >= 5) {
    insights.push({
      id: 'doc_backlog',
      severity: incompleteDocs >= 15 ? 'high' : 'warning',
      title: 'Documentation backlog',
      body: `${incompleteDocs} shift(s) have incomplete documentation. Consider reviewing compliance queue.`,
    });
  }
  if (openIncidents >= 1) {
    insights.push({
      id: 'ai_incidents',
      severity: openIncidents >= 3 ? 'critical' : 'warning',
      title: 'AI incidents open',
      body: `${openIncidents} AI incident alert(s) require review in Action Center.`,
    });
  }
  if (criticalTickets >= 1) {
    insights.push({
      id: 'critical_tickets',
      severity: 'high',
      title: 'Critical support tickets',
      body: `${criticalTickets} critical ticket(s) are still open.`,
    });
  }
  if (toNumber(runningShifts.pending_clock_in) >= 3) {
    insights.push({
      id: 'pending_clockin',
      severity: 'info',
      title: 'Pending clock-ins',
      body: `${runningShifts.pending_clock_in} shift(s) are waiting for clock-in.`,
    });
  }

  return {
    headline: 'RiverGrand Operations Snapshot',
    kpis,
    insights,
    operational_health: level,
    operational_health_reason: reason,
    generated_at: new Date().toISOString(),
  };
};
