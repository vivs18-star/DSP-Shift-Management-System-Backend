export const FEATURE_AREAS: Record<string, readonly string[]> = {
  'Help chat': [
    'classify_intent',
    'knowledge_agent',
    'support_agent',
    'support_ticket_summary',
    'preference_inference',
  ],
  'Shift AI': [
    'care_plan_validation',
    'care_plan_item_suggestion',
    'shift_summary_generation',
    'shift_note_generation',
    'incident_detection',
    'note_duplicate',
    'shift_form_extraction',
  ],
  'Client tools': ['client_note_summary', 'client_checklist_generation'],
  'Writing assist': ['rephrase'],
  'Admin analytics': ['admin_analytics_agent'],
  Evaluation: ['knowledge_eval_judge'],
};

export const FEATURE_TO_AREA: Record<string, string> = Object.fromEntries(
  Object.entries(FEATURE_AREAS).flatMap(([area, feats]) =>
    feats.map((f) => [f, area]),
  ),
);

export const AREA_ORDER: readonly string[] = [
  ...Object.keys(FEATURE_AREAS),
  'Other',
];

export const FEATURE_LABELS: Record<string, string> = {
  classify_intent: 'Intent classification',
  knowledge_agent: 'Knowledge answer (RAG)',
  support_agent: 'Support troubleshooting',
  support_ticket_summary: 'Support ticket summary',
  preference_inference: 'Chat preference inference',
  care_plan_validation: 'Care plan validation',
  care_plan_item_suggestion: 'Care plan item suggestion',
  shift_summary_generation: 'Shift summary (AI Assist)',
  shift_note_generation: 'Shift note generation',
  incident_detection: 'Incident detection',
  note_duplicate: 'Note duplicate check',
  shift_form_extraction: 'Shift form extraction',
  client_note_summary: 'Client note summary',
  client_checklist_generation: 'Client checklist generation',
  rephrase: 'Rephrase',
  admin_analytics_agent: 'Admin analytics agent',
  knowledge_eval_judge: 'Knowledge eval judge',
};

export function featureAreaOf(feature: string): string {
  return FEATURE_TO_AREA[feature] ?? 'Other';
}

export function featureLabelOf(feature: string): string {
  return FEATURE_LABELS[feature] ?? feature;
}

/** Undefined = no area filter; empty array = filter matches nothing. */
export function expandFeatureAreas(areas?: string[]): string[] | undefined {
  if (areas === undefined) {
    return undefined;
  }
  const features: string[] = [];
  for (const area of areas) {
    const feats = FEATURE_AREAS[area];
    if (feats) {
      features.push(...feats);
    }
  }
  return features;
}
