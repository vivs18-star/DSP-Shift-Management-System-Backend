import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Roles, SHIFT_STATUS } from '@common/constants';
import { AuthTokenPayload } from '@common/types';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from './entities/visit.entity';
import { PreviousSessionReviewDto } from './dto/previous-session-review.dto';

const PRIOR_SOURCE_STATUSES = [
  SHIFT_STATUS.COMPLETED,
  SHIFT_STATUS.IN_REVIEW,
  SHIFT_STATUS.APPROVED,
];

@Injectable()
export class PreviousSessionReviewService {
  constructor(
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(ShiftCarePlanItem)
    private readonly itemRepo: Repository<ShiftCarePlanItem>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async getPreviousSessionReview(
    visitId: string,
    user: AuthTokenPayload,
  ): Promise<PreviousSessionReviewDto | null> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    const visit = await this.visitRepo.findOne({
      where: { id: visitId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Visit not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      throw new ForbiddenException('Not your shift.');
    }

    const priorVisit = await this.visitRepo
      .createQueryBuilder('visit')
      .where('visit.org_id = :orgId', { orgId })
      .andWhere('visit.patient_id = :clientId', { clientId: visit.clientId })
      .andWhere('visit.status IN (:...statuses)', {
        statuses: PRIOR_SOURCE_STATUSES,
      })
      .andWhere('visit.id != :currentVisitId', { currentVisitId: visitId })
      .orderBy('visit.submitted_at', 'DESC', 'NULLS LAST')
      .addOrderBy('visit.ended_at', 'DESC', 'NULLS LAST')
      .limit(1)
      .getOne();

    if (!priorVisit) {
      return null;
    }

    const items = await this.itemRepo.find({
      where: { visitId: priorVisit.id, deletedAt: IsNull() },
      order: { createdAt: 'ASC' },
    });

    const completedItems = items
      .filter((item) => item.status === 'COMPLETED')
      .map((item) => ({
        sourceLabelKey: item.sourceLabelKey,
        label: item.label,
        status: 'COMPLETED' as const,
        comment: item.comment ?? null,
      }));

    const sourceUser = await this.userRepo.findOne({
      where: { id: priorVisit.dspId },
    });

    const canAutofill = priorVisit.dspId === visit.dspId;

    return {
      sourceVisitId: priorVisit.id,
      sourceDsp: {
        id: priorVisit.dspId,
        firstName: sourceUser?.firstName ?? 'DSP',
        lastName: sourceUser?.lastName ?? '',
      },
      endedAt: priorVisit.endedAt
        ? new Date(priorVisit.endedAt).toISOString()
        : null,
      submittedAt: priorVisit.submittedAt
        ? new Date(priorVisit.submittedAt).toISOString()
        : null,
      canAutofill,
      completedItems,
      summaryNotes: priorVisit.notes ?? null,
      visitPrefill: canAutofill
        ? {
            serviceType: priorVisit.serviceType ?? null,
            notes: priorVisit.notes ?? null,
            clientPresent: Boolean(priorVisit.clientPresent),
            clientPresentNote: priorVisit.clientPresentNote ?? null,
            medicationReviewed: Boolean(priorVisit.medicationReviewed),
            medicationReviewedNote: priorVisit.medicationReviewedNote ?? null,
            followUp: Boolean(priorVisit.followUp),
            followUpNote: priorVisit.followUpNote ?? null,
            safetyCheck: Boolean(priorVisit.safetyCheck),
            safetyCheckNote: priorVisit.safetyCheckNote ?? null,
          }
        : null,
    };
  }
}
