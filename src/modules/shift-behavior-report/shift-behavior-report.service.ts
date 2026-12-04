import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateShiftBehaviorReportDto } from './dto/create-shift-behavior-report.dto';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  ActionItem,
  ActionItemType,
  AlertType,
} from '@modules/action-item/entities/action-item.entity';
import { ActionItemService } from '@modules/action-item/action-item.service';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';

export type ShiftBehaviorReportListItem = {
  id: string;
  description: string;
  createdAt: Date;
};

@Injectable()
export class ShiftBehaviorReportService {
  constructor(
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(ActionItem)
    private readonly actionItemRepo: Repository<ActionItem>,
    private readonly actionItemService: ActionItemService,
  ) {}

  async create(
    dto: CreateShiftBehaviorReportDto,
    user: AuthTokenPayload,
  ): Promise<{ actionItemId: string }> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const visit = await this.assertCanWriteToShift(dto.visitId, orgId, user);

    const [client, dsp] = await Promise.all([
      visit.clientId
        ? this.patientRepo.findOne({ where: { id: visit.clientId } })
        : Promise.resolve(null),
      visit.dspId
        ? this.userRepo.findOne({ where: { id: visit.dspId } })
        : Promise.resolve(null),
    ]);

    const clientName = this.formatName(
      client?.firstName,
      client?.lastName,
      'Client',
    );
    const dspName = this.formatName(dsp?.firstName, dsp?.lastName, 'DSP');
    const description = dto.description.trim();

    if (!description) {
      throw new BadRequestException('Description is required.');
    }

    const reportedAt = new Date();

    const actionItem =
      await this.actionItemService.createNewBehaviorPresentedAlert({
        orgId,
        visitId: visit.id,
        dspId: visit.dspId ?? null,
        clientId: visit.clientId ?? null,
        title: `New behavior reported for ${clientName}. Please review:`,
        details: description,
        context: {
          actionType: 'NEW_BEHAVIOR_PRESENTED',
          reportedAt: reportedAt.toISOString(),
          clientName,
          dspName,
        },
      });

    return { actionItemId: actionItem.id };
  }

  async listForShift(
    shiftId: string,
    user: AuthTokenPayload,
  ): Promise<ShiftBehaviorReportListItem[]> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }
    await this.assertCanWriteToShift(shiftId, orgId, user);

    const rows = await this.actionItemRepo.find({
      where: {
        orgId,
        visitId: shiftId,
        type: ActionItemType.ALERT,
        alertType: AlertType.NEW_BEHAVIOR_PRESENTED,
      },
      order: { createdAt: 'DESC' },
      select: ['id', 'details', 'createdAt'],
    });

    return rows.map((row) => ({
      id: row.id,
      description: (row.details ?? '').trim(),
      createdAt: row.createdAt,
    }));
  }

  private async assertCanWriteToShift(
    visitId: string,
    orgId: string,
    user: AuthTokenPayload,
  ): Promise<Visit> {
    const visit = await this.visitRepo.findOne({
      where: { id: visitId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      throw new ForbiddenException('Not your shift.');
    }
    return visit;
  }

  private formatName(
    firstName: string | null | undefined,
    lastName: string | null | undefined,
    fallback: string,
  ): string {
    return [firstName, lastName].filter(Boolean).join(' ').trim() || fallback;
  }
}
