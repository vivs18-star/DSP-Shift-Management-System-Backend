import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
} from 'typeorm';

export enum SystemConfigCategory {
  DSP_TYPE = 'DSP_TYPE',
  CARE_PLAN_OPTION = 'CARE_PLAN_OPTION',
  /** Global checklist grouping labels (Goals, Checklist, …) with shade colors. */
  CARE_PLAN_CATEGORY = 'CARE_PLAN_CATEGORY',
  CC_TYPE = 'CC_TYPE',
  CLIENT_STATUS = 'CLIENT_STATUS',
  DSP_STATUS = 'DSP_STATUS',
  SCHOOL = 'SCHOOL',
  CERT_LICENSE_EXPIRATION_ALERT = 'CERT_LICENSE_EXPIRATION_ALERT',
  CONTINUING_ED_EXPIRATION_ALERT = 'CONTINUING_ED_EXPIRATION_ALERT',
  INCIDENT_KEYWORD = 'INCIDENT_KEYWORD',
  HOURS_POOL = 'HOURS_POOL',
  CARE_EMPLOYMENT_TYPE = 'CARE_EMPLOYMENT_TYPE',
  CARE_MILES = 'CARE_MILES',
  CARE_EMERGENCY_DISTANCE = 'CARE_EMERGENCY_DISTANCE',
  CARE_TIME_RANGE = 'CARE_TIME_RANGE',
  CARE_NOT_WILLING = 'CARE_NOT_WILLING',
  CARE_NURSE_SKILL = 'CARE_NURSE_SKILL',
  CARE_OIS_LEVEL = 'CARE_OIS_LEVEL',
  CARE_LANGUAGE = 'CARE_LANGUAGE',
  CARE_SPECIALIZATION = 'CARE_SPECIALIZATION',
}

export type CarePlanCategoryStatusOptionMetadata = {
  key: string;
  label: string;
  isSystem?: boolean;
  requireComment?: boolean;
  requireTime?: boolean;
  commentHelpText?: string;
  timeHelpText?: string;
  requireChange?: boolean;
};

/** Extra fields for categories that need more than a label (e.g. color). */
export type SystemConfigMetadata = {
  /** Stable key stored on care-plan items (e.g. GOALS, CHECKLIST). */
  key?: string;
  /** Hex shade used in DSP checklist grouping, e.g. #DBEAFE. */
  color?: string;
  /** For CARE_PLAN_OPTION: grouping key from CARE_PLAN_CATEGORY (e.g. CHECKLIST). */
  categoryKey?: string;
  /**
   * For CARE_PLAN_OPTION: when true, item can have sub-items. Can be combined
   * with parentId for a mid-level item; the tree is at most three levels deep.
   */
  isParent?: boolean;
  /**
   * For CARE_PLAN_OPTION: legacy mirror of the first entry in `parentIds`.
   * Still accepted on write (mapped to `parentIds: [parentId]`).
   */
  parentId?: string | null;
  /**
   * For CARE_PLAN_OPTION: every parent item this sub-item is listed under. An
   * item with several parents is shown under each of them during a shift but
   * stays a single checklist entry.
   */
  parentIds?: string[];
  /**
   * For CARE_PLAN_OPTION: when true, item must be checked before clock-out.
   * DSPs cannot clock out if any required item remains unchecked.
   */
  isRequired?: boolean;
  /**
   * For CARE_PLAN_OPTION: ids of other care supports items that clients reveal
   * only once this item is checked ("If checked, show"). Same org, no self
   * links and no loops; see care-plan-option-linkage.util.ts.
   */
  showWhenCheckedItemIds?: string[];
  /**
   * For seeded CARE_PLAN_OPTION rows: stable identity so the seeder can find a
   * row again after an admin renames it or moves it to another category.
   */
  seedKey?: string;
  /**
   * For seeded CARE_PLAN_OPTION rows: set once an admin edits the category or
   * parent. The seeder then stops resetting that row back to the seed tree.
   */
  seedHierarchyOverridden?: boolean;
  /** When true, DSPs may use AI assist on items in this category. */
  aiSummaryAvailable?: boolean;
  /**
   * When true, DSPs see this category as a button on the shift checklist.
   * Opening it shows subcategory options (if any), then the item list.
   */
  condensed?: boolean;
  /**
   * When true, items in this category are recorded as checkboxes only and the
   * DSP writes one section-level summary ("How did you support all the above
   * items?") instead of a note per item.
   */
  oneSummaryForSection?: boolean;
  /**
   * CARE_PLAN_CATEGORY: default "Time Required" for the category's care
   * supports items. CARE_PLAN_OPTION: the item's own value (inherited from its
   * category when not set explicitly; admins may override per item).
   */
  timeRequired?: boolean;
  /**
   * CARE_PLAN_CATEGORY: default "Notes Required" for the category's care
   * supports items. CARE_PLAN_OPTION: the item's own value (inherited from its
   * category when not set explicitly; admins may override per item).
   */
  notesRequired?: boolean;
  /** Configurable completion statuses and per-status field requirements. */
  statusOptions?: CarePlanCategoryStatusOptionMetadata[];
  /** For HOURS_POOL: eXPRES billing code (e.g. NA, ZC, R3, RB). */
  eXPRESCode?: string;
  /** For HOURS_POOL: ratio label for display (e.g. '1:1', '2:1'). */
  ratioLabel?: string;
  /** For HOURS_POOL: true for computed pseudo-pools like "Total Available". */
  isDerived?: boolean;
  [key: string]: unknown;
};

@Entity({ name: 'system_configs' })
export class SystemConfig {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ type: 'varchar', length: 50 })
  category: SystemConfigCategory;

  @Column({ type: 'text' })
  label: string;

  /** If true, item was seeded by the system and cannot be deleted by users */
  @Column({ type: 'boolean', name: 'is_system', default: false })
  isSystem: boolean;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @Column({ type: 'int', name: 'sort_order', default: 0 })
  sortOrder: number;

  /** Optional JSON metadata (e.g. category key + color for CARE_PLAN_CATEGORY). */
  @Column({ type: 'jsonb', nullable: true })
  metadata: SystemConfigMetadata | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;
}
