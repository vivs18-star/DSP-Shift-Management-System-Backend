import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import moment from 'moment';
import { Repository } from 'typeorm';
import { ShiftIncident } from './entities/shift-incident.entity';
import { CreateShiftIncidentDto } from './dto/create-shift-incident.dto';
import { isUniqueViolation } from '@common/utils/unique-violation.util';

export const SHIFT_INCIDENT_CLIENT_REQUEST_UNIQUE_INDEX =
  'UQ_shift_incidents_created_by_client_request_id';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { ActionItemService } from '@modules/action-item/action-item.service';
import { IncidentKeywordScanService } from '@modules/incident-keyword/incident-keyword-scan.service';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';

@Injectable()
export class ShiftIncidentService {
  constructor(
    @InjectRepository(ShiftIncident)
    private readonly incidentRepo: Repository<ShiftIncident>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly actionItemService: ActionItemService,
    private readonly incidentKeywordScanService: IncidentKeywordScanService,
  ) {}

  async create(
    dto: CreateShiftIncidentDto,
    user: AuthTokenPayload,
  ): Promise<ShiftIncident> {
    const { incident } = await this.createWithReceipt(dto, user);
    return incident;
  }

  /**
   * Creates an incident report. When the device sends a `clientRequestId`
   * (offline-queued report) that this user already synced, the original report
   * is returned with `deduplicated: true` and no second alert is raised.
   */
  async createWithReceipt(
    dto: CreateShiftIncidentDto,
    user: AuthTokenPayload,
  ): Promise<{ incident: ShiftIncident; deduplicated: boolean }> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const visit = await this.assertCanWriteToShift(dto.visitId, orgId, user);

    const clientRequestId = dto.clientRequestId ?? null;
    if (clientRequestId && user.id) {
      const prior = await this.findByClientRequestId(user.id, clientRequestId);
      if (prior) {
        return {
          incident: this.assertSameShift(prior, visit.id),
          deduplicated: true,
        };
      }
    }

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

    const clientCapturedAt = this.parseDate(dto.clientCapturedAt);
    const occurredAt = dto.occurredAt
      ? new Date(dto.occurredAt)
      : (clientCapturedAt ?? new Date());
    const defaultOccurredAt = dto.defaultOccurredAt
      ? new Date(dto.defaultOccurredAt)
      : null;

    // Use the original location from the frontend (what was shown when modal opened)
    const originalLocation =
      dto.originalLocation?.trim() || visit.address || client?.address || null;
    const submittedLocation = dto.location?.trim() || null;
    const location = submittedLocation ?? originalLocation;

    // Detect if location was changed by DSP
    const locationChanged =
      submittedLocation !== null &&
      originalLocation !== null &&
      submittedLocation.toLowerCase() !== originalLocation.toLowerCase();

    // Detect if time was changed by DSP
    const timeChanged = this.hasIncidentTimeChanged(
      occurredAt,
      defaultOccurredAt,
    );

    const details = dto.details.trim();

    if (!details) {
      throw new BadRequestException('Incident details are required.');
    }

    let incident: ShiftIncident;
    try {
      incident = await this.incidentRepo.save(
        this.incidentRepo.create({
          orgId,
          visitId: visit.id,
          clientId: visit.clientId ?? null,
          dspId: visit.dspId ?? null,
          occurredAt,
          location,
          details,
          createdBy: user.id ?? null,
          clientRequestId,
          clientCapturedAt,
        }),
      );
    } catch (error) {
      // Two uploads of the same queued report raced on the unique index.
      const raced =
        clientRequestId &&
        user.id &&
        isUniqueViolation(error, SHIFT_INCIDENT_CLIENT_REQUEST_UNIQUE_INDEX)
          ? await this.findByClientRequestId(user.id, clientRequestId)
          : null;
      if (raced) {
        return {
          incident: this.assertSameShift(raced, visit.id),
          deduplicated: true,
        };
      }
      throw error;
    }

    // Build context for the single incident alert
    const alertContext: Record<string, unknown> = {
      actionType: 'MANUAL_INCIDENT_REPORTED',
      incidentId: incident.id,
      occurredAt: occurredAt.toISOString(),
      reportedOccurredAt: occurredAt.toISOString(),
      location,
      originalLocation,
      clientName,
      dspName,
      locationChanged,
      timeChanged,
    };

    // Add location change info if applicable
    if (locationChanged) {
      alertContext.reportedLocation = submittedLocation;
    }

    // Add time change info if applicable
    if (timeChanged && defaultOccurredAt) {
      alertContext.originalOccurredAt = defaultOccurredAt.toISOString();
    }

    // Build alert title based on what changed
    let alertTitle = `Incident Occurred with ${clientName} and ${dspName}`;
    if (locationChanged && timeChanged) {
      alertTitle = `Incident Reported (Location & Time Changed) - ${clientName}`;
    } else if (locationChanged) {
      alertTitle = `Incident Reported (Location Changed) - ${clientName}`;
    } else if (timeChanged) {
      alertTitle = `Incident Reported (Time Changed) - ${clientName}`;
    }

    const actionItem = await this.actionItemService.createManualIncidentAlert({
      orgId,
      visitId: visit.id,
      dspId: visit.dspId ?? null,
      clientId: visit.clientId ?? null,
      title: alertTitle,
      details,
      context: alertContext,
    });

    incident.actionItemId = actionItem.id;
    await this.incidentRepo.update(incident.id, {
      actionItemId: actionItem.id,
    });

    void this.incidentKeywordScanService.scanAndAlert({
      orgId,
      visitId: visit.id,
      dspId: visit.dspId ?? null,
      clientId: visit.clientId ?? null,
      sources: [{ source: 'Incident Details', text: details }],
    });

    return { incident, deduplicated: false };
  }

  private findByClientRequestId(
    createdBy: string,
    clientRequestId: string,
  ): Promise<ShiftIncident | null> {
    return this.incidentRepo.findOne({
      where: { createdBy, clientRequestId },
    });
  }

  /** A reused clientRequestId on a different shift is a device bug, not a replay. */
  private assertSameShift(
    incident: ShiftIncident,
    visitId: string,
  ): ShiftIncident {
    if (incident.visitId !== visitId) {
      throw new ConflictException(
        'This clientRequestId was already used for an incident on another shift.',
      );
    }
    return incident;
  }

  private parseDate(raw: string | undefined): Date | null {
    if (!raw) return null;
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  async listForShift(
    shiftId: string,
    user: AuthTokenPayload,
  ): Promise<ShiftIncident[]> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }
    await this.assertCanWriteToShift(shiftId, orgId, user);

    return this.incidentRepo.find({
      where: { visitId: shiftId },
      order: { occurredAt: 'DESC' },
    });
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

  private hasIncidentTimeChanged(
    occurredAt: Date,
    defaultOccurredAt: Date | null,
  ): boolean {
    if (!defaultOccurredAt || Number.isNaN(defaultOccurredAt.getTime())) {
      return false;
    }

    return (
      moment(occurredAt).format('YYYY-MM-DD HH:mm') !==
      moment(defaultOccurredAt).format('YYYY-MM-DD HH:mm')
    );
  }
}
