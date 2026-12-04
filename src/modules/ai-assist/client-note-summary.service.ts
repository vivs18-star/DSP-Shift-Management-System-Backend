import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { successResponse } from '@common/utils';
import { Patient } from '@modules/patient/entities/patient.entity';
import {
  ClientNoteSourceDto,
  ClientNoteSummaryDto,
  ClientNoteSummaryWithSourcesDto,
} from './dto/client-note-summary.dto';
import { ShiftSummaryClient } from './shift-summary.client';
import type { ClientNoteSource } from './shift-summary.types';

const MAX_RANGE_DAYS = 90;

/**
 * MED-BUG-34: client-note dates are labeled in the organization's local time.
 * There is no per-organization time zone column yet (HIGH-BUG-10), so the
 * agency zone is used, the same default the alert send window uses.
 */
export const CLIENT_NOTE_SUMMARY_DEFAULT_TIME_ZONE = 'America/Chicago';

@Injectable()
export class ClientNoteSummaryService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    private readonly shiftSummaryClient: ShiftSummaryClient,
  ) {}

  async summarizeWithSources(
    dto: ClientNoteSummaryWithSourcesDto,
    orgId: string,
    userId: string,
  ) {
    return this.summarize(dto, dto.sources, orgId, userId);
  }

  resolveSources(sources: ClientNoteSourceDto[]): ClientNoteSource {
    const includeShifts = sources.includes(ClientNoteSourceDto.SHIFT_NOTES);
    const includeGoals = sources.includes(ClientNoteSourceDto.GOAL_COMMENTS);
    const includeChat = sources.includes(ClientNoteSourceDto.CHAT_MESSAGES);
    if (includeShifts && includeGoals && !includeChat) {
      return 'shift_notes_and_goal_comments';
    }
    if (includeGoals && !includeShifts && !includeChat) {
      return 'goal_comments';
    }
    if (includeChat && !includeShifts && !includeGoals) {
      return 'chat_messages';
    }
    if (includeShifts && !includeGoals && !includeChat) {
      return 'shift_notes';
    }
    return 'shift_notes';
  }

  async summarize(
    dto: ClientNoteSummaryDto,
    sources: ClientNoteSourceDto[] | ClientNoteSource,
    orgId: string,
    userId: string,
  ) {
    this.assertDateRange(dto.startDate, dto.endDate);
    await this.assertClientInOrg(dto.clientId, orgId);

    const startDate = dto.startDate.slice(0, 10);
    const endDate = dto.endDate.slice(0, 10);
    const sourceList = Array.isArray(sources)
      ? sources
      : ([sources] as ClientNoteSourceDto[]);
    const legacySource = Array.isArray(sources)
      ? this.resolveSources(sources)
      : sources;
    const { data } = await this.shiftSummaryClient.summarizeClientNotes(
      {
        client_id: dto.clientId,
        dsp_ids: dto.dspIds?.length ? dto.dspIds : undefined,
        start_date: startDate,
        end_date: endDate,
        period: dto.period,
        detail: dto.detail,
        source: legacySource,
        sources: sourceList,
        timezone: CLIENT_NOTE_SUMMARY_DEFAULT_TIME_ZONE,
      },
      { orgId, userId },
    );

    return successResponse(data, 'Client notes summarized');
  }

  private async assertClientInOrg(
    clientId: string,
    orgId: string,
  ): Promise<void> {
    const client = await this.patientRepo.findOne({
      where: { id: clientId, orgId },
      select: ['id'],
    });
    if (!client) {
      throw new NotFoundException('Client not found.');
    }
  }

  private assertDateRange(startDate: string, endDate: string): void {
    const start = new Date(`${startDate.slice(0, 10)}T00:00:00Z`);
    const end = new Date(`${endDate.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Invalid date range.');
    }
    if (end < start) {
      throw new BadRequestException('endDate must be on or after startDate.');
    }
    const diffDays = (end.getTime() - start.getTime()) / 86_400_000;
    if (diffDays > MAX_RANGE_DAYS) {
      throw new BadRequestException(
        `Date range cannot exceed ${MAX_RANGE_DAYS} days.`,
      );
    }
  }
}
