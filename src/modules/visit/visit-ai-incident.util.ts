export type IncidentSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type IncidentPayload = {
  severity: IncidentSeverity;
  confidence: number;
  incidentTypes: string[];
  incidentSummary: string;
  recommendedAdminReview: boolean;
  suggestedNextStep: string;
};

export function mapSeverityToActionPriority(
  severity: IncidentSeverity,
): 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' {
  if (severity === 'CRITICAL') return 'URGENT';
  if (severity === 'HIGH') return 'HIGH';
  if (severity === 'LOW') return 'LOW';
  return 'MEDIUM';
}
