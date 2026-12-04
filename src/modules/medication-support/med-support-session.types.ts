import { MedicationSignerRole } from './entities/medication-log-entry.entity';

export const MED_SUPPORT_JWT_TYP = 'med_support' as const;

export interface MedSupportSessionPayload {
  typ: typeof MED_SUPPORT_JWT_TYP;
  patientId: string;
  orgId: string;
  accessToken: string;
  signerName: string;
  signerRole: MedicationSignerRole;
}
