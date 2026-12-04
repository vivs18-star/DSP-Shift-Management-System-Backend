export const DSP_VIEW_BLOCK_IDS = [
  'notepad',
  'carePlan',
  'aiSummary',
  'shiftNotes',
  'medicalProfessionalVisits',
  'reviewPlans',
  'reportIncident',
  'photo',
] as const;

export type DspViewBlockId = (typeof DSP_VIEW_BLOCK_IDS)[number];

export const DSP_VIEW_BLOCK_DEFAULT_ORDER: DspViewBlockId[] = [
  ...DSP_VIEW_BLOCK_IDS,
];
