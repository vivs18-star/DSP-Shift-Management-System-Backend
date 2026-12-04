import { Repository } from 'typeorm';

import { CaregiverPatient } from './entities/caregiver-patient.entity';

export async function softRemoveCaregiverLinksForPatient(
  repo: Repository<CaregiverPatient>,
  patientId: string,
  deletedBy?: string | null,
): Promise<void> {
  const now = new Date();
  await repo
    .createQueryBuilder()
    .update(CaregiverPatient)
    .set({ deletedAt: now, deletedBy: deletedBy ?? null })
    .where('patient_id = :pid', { pid: patientId })
    .andWhere('deleted_at IS NULL')
    .execute();
}

export async function softRemoveCaregiverLinksForUser(
  repo: Repository<CaregiverPatient>,
  userId: string,
  deletedBy?: string | null,
): Promise<void> {
  const now = new Date();
  await repo
    .createQueryBuilder()
    .update(CaregiverPatient)
    .set({ deletedAt: now, deletedBy: deletedBy ?? null })
    .where('user_id = :uid', { uid: userId })
    .andWhere('deleted_at IS NULL')
    .execute();
}

export async function softRemoveCaregiverLinksForPairs(
  repo: Repository<CaregiverPatient>,
  userId: string,
  patientIds: string[],
  deletedBy?: string | null,
): Promise<void> {
  if (!patientIds.length) return;
  const now = new Date();
  await repo
    .createQueryBuilder()
    .update(CaregiverPatient)
    .set({ deletedAt: now, deletedBy: deletedBy ?? null })
    .where('user_id = :uid', { uid: userId })
    .andWhere('patient_id IN (:...ids)', { ids: patientIds })
    .andWhere('deleted_at IS NULL')
    .execute();
}
