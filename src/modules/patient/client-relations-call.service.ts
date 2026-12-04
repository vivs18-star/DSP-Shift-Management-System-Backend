import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ACTIVITY_LOGS } from '@common/constants';
import { successResponse } from '@common/utils';
import { ActivityLogsService } from '@modules/activity-logs/activity-logs.service';
import { DataSource, Repository } from 'typeorm';
import { CreateClientRelationsCallDto } from './dto/client-relations-call.dto';
import { ClientRelationsCall } from './entities/client-relations-call.entity';
import { Patient } from './entities/patient.entity';

@Injectable()
export class ClientRelationsCallService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(ClientRelationsCall)
    private readonly callRepository: Repository<ClientRelationsCall>,
    private readonly dataSource: DataSource,
    private readonly activityLogger: ActivityLogsService,
  ) {}

  async createCall(
    patientId: string,
    orgId: string,
    dto: CreateClientRelationsCallDto,
    userId: string,
  ) {
    const patient = await this.getPatientOrThrow(patientId, orgId);
    const callDateTime = new Date(dto.callDateTime);
    if (Number.isNaN(callDateTime.getTime())) {
      throw new BadRequestException('A valid call date and time is required.');
    }
    if (callDateTime.getTime() > Date.now()) {
      throw new BadRequestException(
        'Call date and time cannot be in the future.',
      );
    }

    const notes = dto.notes?.trim() || null;
    const concerns = dto.concerns?.trim() || null;

    const saved = await this.dataSource.transaction(async (manager) => {
      const callRepo = manager.getRepository(ClientRelationsCall);
      const patientRepo = manager.getRepository(Patient);

      const call = callRepo.create({
        orgId,
        patientId: patient.id,
        callDateTime,
        notes,
        concerns,
        recordedByUserId: userId,
      });
      const created = await callRepo.save(call);

      const maxRows = await callRepo
        .createQueryBuilder('call')
        .select('MAX(call.callDateTime)', 'maxCallDateTime')
        .where('call.patientId = :patientId', { patientId: patient.id })
        .andWhere('call.orgId = :orgId', { orgId })
        .getRawOne<{ maxCallDateTime: Date | null }>();

      await patientRepo.update(
        { id: patient.id, orgId },
        { lastCallAt: maxRows?.maxCallDateTime ?? callDateTime },
      );

      return created;
    });

    const clientName =
      `${patient.firstName ?? ''} ${patient.lastName ?? ''}`.trim() ||
      'Unknown client';

    await this.activityLogger.success(
      ACTIVITY_LOGS.RECORD_CLIENT_RELATIONS_CALL,
      {
        actorUserId: userId,
        orgId,
        resource: 'Patient',
        description: `Recorded client relations call for ${clientName} at ${callDateTime.toISOString()}`,
      },
    );

    return successResponse(
      {
        id: saved.id,
        patientId: saved.patientId,
        callDateTime: saved.callDateTime,
        lastCallAt: saved.callDateTime,
      },
      'Client relations call recorded successfully',
    );
  }

  async getHistory(patientId: string, orgId: string, page = 1, limit = 20) {
    await this.getPatientOrThrow(patientId, orgId);
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(Math.max(1, limit), 100);
    const skip = (safePage - 1) * safeLimit;

    const countRows = await this.callRepository.query(
      `SELECT COUNT(*)::int AS total
       FROM client_relations_calls call
       WHERE call.patient_id = $1 AND call.org_id = $2`,
      [patientId, orgId],
    );
    const total = Number(countRows[0]?.total ?? 0);

    const rows = await this.callRepository.query(
      `SELECT
         call.id AS "id",
         call.call_date_time AS "callDateTime",
         call.notes AS "notes",
         call.concerns AS "concerns",
         call.recorded_by_user_id AS "recordedByUserId",
         call.created_at AS "createdAt",
         NULLIF(TRIM(CONCAT(recorder.first_name, ' ', recorder.last_name)), '') AS "recordedByName",
         recorder.email AS "recordedByEmail"
       FROM client_relations_calls call
       LEFT JOIN users recorder
         ON recorder.id = call.recorded_by_user_id
         AND recorder.deleted_at IS NULL
       WHERE call.patient_id = $1 AND call.org_id = $2
       ORDER BY call.call_date_time DESC
       LIMIT $3 OFFSET $4`,
      [patientId, orgId, safeLimit, skip],
    );

    return successResponse(
      {
        rows,
        total,
        page: safePage,
        limit: safeLimit,
        hasMore: skip + rows.length < total,
      },
      'Client relations calls fetched successfully',
    );
  }

  private async getPatientOrThrow(patientId: string, orgId: string) {
    const patient = await this.patientRepository.findOne({
      where: { id: patientId, orgId },
    });
    if (!patient) {
      throw new NotFoundException('Patient not found');
    }
    return patient;
  }
}
