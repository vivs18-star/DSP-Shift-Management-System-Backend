import { SystemConfigMetadata } from './entities/system-config.entity';

export type CarePlanOptionSeedItem = {
  label: string;
  isParent?: boolean;
  children?: CarePlanOptionSeedItem[];
};

export type CarePlanOptionSeedGroup = {
  categoryKey: string;
  items: CarePlanOptionSeedItem[];
};

export const CARE_PLAN_OPTION_SEED_GROUPS: CarePlanOptionSeedGroup[] = [
  {
    categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
    items: [
      { label: 'Communication' },
      {
        label: 'ADLs & IADLs',
        isParent: true,
        children: [
          {
            label: 'Dressing',
            isParent: true,
            children: [
              { label: 'Transferring and Positioning' },
              { label: 'Mobility' },
              { label: 'Eating and Tube Feeding' },
              { label: 'Elimination' },
              { label: 'Showering and Bathing' },
              { label: 'Oral Hygiene' },
              { label: 'General Hygiene' },
              { label: 'Housework' },
              { label: 'Meal Preparation' },
              { label: 'Laundry' },
              { label: 'Transportation' },
              { label: 'Money Management' },
              { label: 'Light Shopping' },
            ],
          },
        ],
      },
      {
        label: 'Behaviors',
        isParent: true,
        children: [
          { label: 'Injurious to Self' },
          { label: 'Aggressive or Combative' },
          { label: 'Injurious to Animals' },
          { label: 'Aggressive Toward Others, Verbal' },
          { label: 'Socially Unacceptable Behavior' },
          { label: 'Sexual Aggression / Assault' },
          { label: 'Property Destruction' },
          { label: 'Leaving Supervised Area' },
          { label: 'Pica and/or Placing Non-edible Objects in Mouth' },
          { label: 'Difficulties Regulating Emotions' },
          { label: 'Refusing ADL/IADL and/or Medical Care' },
          { label: 'Rapid Ingestion of Foods or Liquids' },
          { label: 'Withdrawal' },
          { label: 'Intrusiveness' },
          { label: 'Susceptibility to Victimization' },
          { label: 'Legal Involvement' },
          { label: 'Other Behavior Issues' },
          { label: 'Substance Abuse Issues' },
        ],
      },
      {
        label: 'Safety',
        isParent: true,
        children: [
          { label: 'Safety Awareness and Support' },
          { label: 'Environmental Safety' },
        ],
      },
      {
        label: 'Medical',
        isParent: true,
        children: [
          { label: 'General Medical Supports' },
          { label: 'Conditions and Diagnoses' },
          { label: 'Seizure and Diabetes' },
          { label: 'Treatments and Therapies' },
          { label: 'Medication Administration' },
        ],
      },
    ],
  },
  {
    categoryKey: 'IDENTIFIED_RISKS',
    items: [
      {
        label: 'Health & Medical',
        isParent: true,
        children: [
          { label: 'Aspiration' },
          { label: 'Choking' },
          { label: 'Constipation' },
          { label: 'Dehydration' },
          { label: 'Diabetes' },
          { label: 'General medical supports' },
          { label: 'Injury due to falling' },
          { label: 'Lack of access to medical care' },
          { label: 'Medication management' },
          { label: 'Other serious health or medical issues' },
          { label: 'Seizures' },
          { label: 'Unreported pain or illness' },
        ],
      },
      {
        label: 'Safety',
        isParent: true,
        children: [
          { label: 'Court-mandated protection' },
          { label: 'Court-mandated restrictions' },
          {
            label:
              'Enters into contracts that he/she may not be able to complete',
          },
          { label: 'Fire evacuation safety' },
          { label: 'Household chemical safety' },
          { label: 'Judgment/decision-making' },
          { label: 'Other safety issues' },
          { label: 'Physical ability' },
          { label: 'Safety and cleanliness of the residence' },
          { label: 'Significant risk of exploitation' },
          { label: 'Vehicle/traffic safety' },
          { label: 'Water temperature safety' },
        ],
      },
      {
        label: 'Financial',
        isParent: true,
        children: [{ label: 'Financial, potential for financial abuse' }],
      },
      {
        label: 'Mental Health',
        isParent: true,
        children: [
          { label: 'Mental health' },
          { label: 'Other mental health issues' },
          { label: 'Suicide' },
        ],
      },
      {
        label: 'Behavior',
        isParent: true,
        children: [
          { label: 'Aggressive or combative/physical aggression' },
          { label: 'Aggressive towards others, verbal' },
          { label: 'Difficulties regulating emotions' },
          { label: 'Extreme food or liquid-seeking behavior' },
          { label: 'Harm to animals' },
          { label: 'Illegal behavior/legal involvement' },
          { label: 'Intrusiveness' },
          { label: 'Leaving supervised settings' },
          { label: 'Other behavior issues' },
          { label: 'Pica and/or placing non-edible objects in mouth' },
          { label: 'Property destruction' },
          { label: 'Refusing ADL/IADL and/or medical care' },
          { label: 'Self-injury' },
          { label: 'Substance abuse' },
          {
            label: 'Undesirable sexual behavior, sexual aggression/assault',
          },
          {
            label: 'Unsafe social behavior/socially unacceptable behavior',
          },
          { label: 'Unsafe use of flammable materials' },
          { label: 'Use of objects as weapons' },
          { label: 'Withdrawal' },
        ],
      },
    ],
  },
];

/** Stable identity for a seeded row, independent of admin edits. */
export function carePlanOptionSeedKey(
  categoryKey: string,
  label: string,
): string {
  return `${categoryKey}:${label}`;
}

export function buildCarePlanOptionSeedMetadata(
  categoryKey: string,
  label: string,
  opts?: { isParent?: boolean; parentId?: string | null },
): SystemConfigMetadata {
  return {
    categoryKey,
    isParent: opts?.isParent === true,
    parentId: opts?.parentId ?? null,
    parentIds: opts?.parentId ? [opts.parentId] : [],
    seedKey: carePlanOptionSeedKey(categoryKey, label),
  };
}
