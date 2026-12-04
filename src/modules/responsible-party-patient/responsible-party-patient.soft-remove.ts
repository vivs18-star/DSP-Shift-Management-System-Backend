import { Repository } from 'typeorm';

import { ResponsiblePartyPatient } from './entities/responsible-party-patient.entity';

export async function softRemoveResponsiblePartyLinksForPatient(
  repo: Repository<ResponsiblePartyPatient>,
  patientId: string,
  deletedBy?: string | null,
): Promise<void> {
  const now = new Date();
  await repo
    .createQueryBuilder()
    .update(ResponsiblePartyPatient)
    .set({ deletedAt: now, deletedBy: deletedBy ?? null })
    .where('patient_id = :pid', { pid: patientId })
    .andWhere('deleted_at IS NULL')
    .execute();
}

export async function softRemoveResponsiblePartyLinksForUser(
  repo: Repository<ResponsiblePartyPatient>,
  userId: string,
  deletedBy?: string | null,
): Promise<void> {
  const now = new Date();
  await repo
    .createQueryBuilder()
    .update(ResponsiblePartyPatient)
    .set({ deletedAt: now, deletedBy: deletedBy ?? null })
    .where('user_id = :uid', { uid: userId })
    .andWhere('deleted_at IS NULL')
    .execute();
}

export async function softRemoveResponsiblePartyLinksForPairs(
  repo: Repository<ResponsiblePartyPatient>,
  userId: string,
  patientIds: string[],
  deletedBy?: string | null,
): Promise<void> {
  if (!patientIds.length) return;
  const now = new Date();
  await repo
    .createQueryBuilder()
    .update(ResponsiblePartyPatient)
    .set({ deletedAt: now, deletedBy: deletedBy ?? null })
    .where('user_id = :uid', { uid: userId })
    .andWhere('patient_id IN (:...ids)', { ids: patientIds })
    .andWhere('deleted_at IS NULL')
    .execute();
}
