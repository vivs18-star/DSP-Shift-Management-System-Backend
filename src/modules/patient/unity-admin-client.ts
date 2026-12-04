import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { IsNull, Repository } from 'typeorm';
import { Patient } from './entities/patient.entity';

/** Display name the DSP Unity Admin clock-in button looks up. */
export const UNITY_ADMIN_CLIENT = {
  firstName: 'Unity',
  lastName: 'Admin',
  address: 'Unity Administrative Office',
  phone: 'N/A',
  status: 'ACTIVE',
} as const;

export const UNITY_ADMIN_DISPLAY_NAME = `${UNITY_ADMIN_CLIENT.firstName} ${UNITY_ADMIN_CLIENT.lastName}`;

const UNITY_ADMIN_NAME_SQL = `LOWER(TRIM(CONCAT_WS(' ', patients.first_name, patients.last_name))) LIKE :unityAdminName`;

export function isUnityAdminClientName(
  firstName?: string | null,
  lastName?: string | null,
): boolean {
  return `${firstName ?? ''} ${lastName ?? ''}`
    .trim()
    .toLowerCase()
    .includes('unity admin');
}

export async function findUnityAdminClient(
  patientRepo: Pick<Repository<Patient>, 'createQueryBuilder'>,
  orgId: string,
): Promise<Patient | null> {
  return patientRepo
    .createQueryBuilder('patients')
    .where('patients.org_id = :orgId', { orgId })
    .andWhere('patients.deleted_at IS NULL')
    .andWhere(UNITY_ADMIN_NAME_SQL, { unityAdminName: '%unity admin%' })
    .getOne();
}

export async function ensureUnityAdminClient(
  patientRepo: Repository<Patient>,
  orgId: string,
): Promise<Patient> {
  const existing = await findUnityAdminClient(patientRepo, orgId);
  if (existing) return existing;

  return patientRepo.save(
    patientRepo.create({
      orgId,
      firstName: UNITY_ADMIN_CLIENT.firstName,
      lastName: UNITY_ADMIN_CLIENT.lastName,
      address: UNITY_ADMIN_CLIENT.address,
      phone: UNITY_ADMIN_CLIENT.phone,
      status: UNITY_ADMIN_CLIENT.status,
      availableHours: 0,
      monthlyHoursAllocation: 0,
    }),
  );
}

/**
 * DSP clock-in options are assignment-scoped. Without this link the
 * Unity Admin button cannot see the system client.
 */
export async function assignUnityAdminToDsp(
  patientRepo: Repository<Patient>,
  caregiverRepo: Repository<CaregiverPatient>,
  orgId: string,
  userId: string,
): Promise<Patient> {
  const client = await ensureUnityAdminClient(patientRepo, orgId);
  const existing = await caregiverRepo.findOne({
    where: { userId, clientId: client.id, deletedAt: IsNull() },
  });
  if (!existing) {
    await caregiverRepo.save({
      userId,
      clientId: client.id,
    });
  }
  return client;
}
