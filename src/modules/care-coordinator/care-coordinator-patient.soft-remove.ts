import { Repository } from 'typeorm';

import { CareCoordinatorPatient } from './entities/care-coordinator-patient.entity';

export async function softRemoveCcpByPatientId(
  repo: Repository<CareCoordinatorPatient>,
  patientId: string,
  deletedBy?: string | null,
): Promise<void> {
  const now = new Date();
  await repo
    .createQueryBuilder()
    .update(CareCoordinatorPatient)
    .set({ deletedAt: now, deletedBy: deletedBy ?? null })
    .where('patient_id = :pid', { pid: patientId })
    .andWhere('deleted_at IS NULL')
    .execute();
}

export async function softRemoveCcpByCoordinatorId(
  repo: Repository<CareCoordinatorPatient>,
  careCoordinatorId: string,
  deletedBy?: string | null,
): Promise<void> {
  const now = new Date();
  await repo
    .createQueryBuilder()
    .update(CareCoordinatorPatient)
    .set({ deletedAt: now, deletedBy: deletedBy ?? null })
    .where('care_coordinator_id = :cid', { cid: careCoordinatorId })
    .andWhere('deleted_at IS NULL')
    .execute();
}
