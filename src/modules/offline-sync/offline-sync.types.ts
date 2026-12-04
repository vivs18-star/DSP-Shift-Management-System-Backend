import type { FormSubmissionData } from '@modules/form-template/form-template.types';
import type {
  EmergencyPlanScope,
  EmergencyPlanSourceType,
} from '@modules/emergency-plan/entities/emergency-plan.entity';

/** Bump when the bundle shape changes so mobile caches can be invalidated. */
export const OFFLINE_BUNDLE_SCHEMA_VERSION = 1;

/**
 * After this many seconds since `syncedAt` the mobile client should show a
 * stale-data indicator (data is still readable, just flagged as old).
 */
export const OFFLINE_BUNDLE_STALE_AFTER_SECONDS = 24 * 60 * 60;

export interface OfflineUnavailableFeature {
  key: string;
  label: string;
  reason: string;
}

/**
 * Features the mobile app must label as "Not available offline".
 * Everything not in the bundle needs a live connection.
 */
export const OFFLINE_UNAVAILABLE_FEATURES: OfflineUnavailableFeature[] = [
  {
    key: 'CLOCK_IN_OUT',
    label: 'Clock in / clock out',
    reason: 'EVV verification needs a live connection and location check.',
  },
  {
    key: 'SHIFT_SCHEDULE',
    label: 'Shift schedule',
    reason: 'Schedules change often and are only shown live.',
  },
  {
    key: 'CHAT',
    label: 'Messages',
    reason: 'Messaging requires a connection.',
  },
  {
    key: 'FORMS_SUBMISSION',
    label: 'Forms and reports',
    reason: 'Submissions are not queued offline.',
  },
  {
    key: 'FILES',
    label: 'Client files and documents',
    reason:
      'Documents (including PDF emergency plans) must be opened while online.',
  },
  {
    key: 'CARE_PLAN_COMPLETION',
    label: 'Care plan checklist completion',
    reason: 'Checklist completion is recorded against a live shift.',
  },
];

export interface OfflineCarePlanItem {
  id: string;
  label: string;
  category: string | null;
  actionable: boolean;
}

export interface OfflineEmergencyPlan {
  id: string;
  name: string;
  scope: EmergencyPlanScope;
  sourceType: EmergencyPlanSourceType;
  /** FORM plans: the submitted instructions, readable offline. */
  instructions: {
    data: FormSubmissionData;
    schema: unknown;
    templateVersion: number | null;
  } | null;
  /** DOCUMENT plans: file metadata only; the file itself needs a connection. */
  document: {
    fileId: string;
    originalFilename: string;
    mimeType: string | null;
    availableOffline: false;
  } | null;
  updatedAt: Date;
}

export interface OfflineClient {
  id: string;
  firstName: string | null;
  lastName: string | null;
  address: string | null;
  buildingNumber: string | null;
  apartmentNumber: string | null;
  county: string | null;
  phone: string | null;
  primaryContactName: string | null;
  primaryContactPhone: string | null;
  notes: string | null;
  carePlan: OfflineCarePlanItem[];
  emergencyPlans: OfflineEmergencyPlan[];
  updatedAt: Date;
}

export interface OfflineBundle {
  schemaVersion: number;
  syncedAt: string;
  staleAfterSeconds: number;
  dspId: string;
  clients: OfflineClient[];
  offlineUnavailable: OfflineUnavailableFeature[];
}
