import {
  BadRequestException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, IsNull } from 'typeorm';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from './entities/visit.entity';
import { SHIFT_STATUS } from '@common/constants';

const logger = new Logger('DspClockInGate');

/**
 * Machine-readable reasons a DSP clock-in is refused. They are sent as `code`
 * on the error body (the global exception filter forwards `code` and its
 * sibling fields), so clients can tell the DSP to clock out of the blocking
 * shift or contact an admin instead of showing a generic failure.
 */
export const DSP_CLOCK_IN_REJECTION = {
  DSP_NOT_FOUND: 'CLOCK_IN_DSP_NOT_FOUND',
  OPEN_SHIFT_SAME_CLIENT: 'CLOCK_IN_OPEN_SHIFT_SAME_CLIENT',
  OPEN_SHIFT_LIMIT: 'CLOCK_IN_OPEN_SHIFT_LIMIT',
} as const;

/** Lock the DSP before checking, including when there are no open visits yet. */
export async function assertDspClockInAllowed(
  manager: EntityManager,
  dspId: string,
  clientId: string,
  excludeVisitId?: string,
): Promise<void> {
  const dsp = await manager.findOne(User, {
    where: { id: dspId, deletedAt: IsNull() },
    lock: { mode: 'pessimistic_write' },
  });
  if (!dsp) {
    logger.warn({
      event: 'clock_in_rejected',
      reason: DSP_CLOCK_IN_REJECTION.DSP_NOT_FOUND,
      userId: dspId,
      clientId,
      visitId: excludeVisitId ?? null,
    });
    throw new NotFoundException({
      code: DSP_CLOCK_IN_REJECTION.DSP_NOT_FOUND,
      message: 'DSP not found',
    });
  }

  const query = manager
    .createQueryBuilder(Visit, 'visit')
    .where('visit.dspId = :dspId', { dspId })
    .andWhere('visit.status IN (:...statuses)', {
      statuses: [SHIFT_STATUS.RUNNING, SHIFT_STATUS.PENDING_CLOCKIN],
    })
    .andWhere('visit.endedAt IS NULL')
    .andWhere('visit.deletedAt IS NULL');
  if (excludeVisitId)
    query.andWhere('visit.id != :excludeVisitId', { excludeVisitId });
  const openVisits = await query.getMany();

  const sameClient = openVisits.filter((visit) => visit.clientId === clientId);
  if (sameClient.length) {
    const blockingVisitIds = sameClient.map((visit) => visit.id);
    logger.warn({
      event: 'clock_in_rejected',
      reason: DSP_CLOCK_IN_REJECTION.OPEN_SHIFT_SAME_CLIENT,
      userId: dspId,
      clientId,
      visitId: excludeVisitId ?? null,
      blockingVisitIds,
    });
    throw new BadRequestException({
      code: DSP_CLOCK_IN_REJECTION.OPEN_SHIFT_SAME_CLIENT,
      message:
        'There is already an open shift for this client. Please clock out from that shift first.',
      blockingVisitId: blockingVisitIds[0],
      blockingVisitIds,
    });
  }
  const limit = dsp.allowOneToTwoCare ? 2 : 1;
  if (openVisits.length >= limit) {
    const blockingVisitIds = openVisits.map((visit) => visit.id);
    logger.warn({
      event: 'clock_in_rejected',
      reason: DSP_CLOCK_IN_REJECTION.OPEN_SHIFT_LIMIT,
      userId: dspId,
      clientId,
      visitId: excludeVisitId ?? null,
      openShiftCount: openVisits.length,
      limit,
      blockingVisitIds,
    });
    throw new BadRequestException({
      code: DSP_CLOCK_IN_REJECTION.OPEN_SHIFT_LIMIT,
      message: dsp.allowOneToTwoCare
        ? 'You already have two open client shifts. Clock out of one before starting another.'
        : 'You already have an open shift. Allow 1 to 2 Care must be enabled by an admin to clock into a second client.',
      blockingVisitId: blockingVisitIds[0],
      blockingVisitIds,
    });
  }
}
