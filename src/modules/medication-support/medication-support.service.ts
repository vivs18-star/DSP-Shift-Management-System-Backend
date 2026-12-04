import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import type { AuthTokenPayload, IJwtOptions } from '@common/types';
import { Roles, SHIFT_STATUS } from '@common/constants';
import * as bcrypt from 'bcrypt';
import { randomBytes, randomUUID } from 'crypto';
import { IsNull, Repository } from 'typeorm';
import {
  CreateMedicationLogEntryDto,
  CreateMedSupportSessionDto,
  VoidMedicationLogEntryDto,
} from './dto/medication-support.dto';
import {
  MedicationLogEntry,
  MedicationSignerRole,
} from './entities/medication-log-entry.entity';
import {
  MED_SUPPORT_JWT_TYP,
  type MedSupportSessionPayload,
} from './med-support-session.types';

const MED_LOG_TIME_ZONE = 'America/Chicago';

export function todayDateString(
  timeZone = MED_LOG_TIME_ZONE,
  now: Date = new Date(),
): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Current wall-clock time as `HH:mm` (24h) in the medication log time zone. */
export function currentTimeString(
  timeZone = MED_LOG_TIME_ZONE,
  now: Date = new Date(),
): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
}

/** Validates an optional `YYYY-MM-DD` date param, defaulting to today. */
export function normalizeDateParam(date?: string): string {
  if (!date?.trim()) return todayDateString();
  const trimmed = date.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new BadRequestException('date must be YYYY-MM-DD');
  }
  const [, y, m, d] = match;
  const parsed = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== Number(y) ||
    parsed.getUTCMonth() !== Number(m) - 1 ||
    parsed.getUTCDate() !== Number(d)
  ) {
    throw new BadRequestException('date must be a valid calendar date');
  }
  return trimmed;
}

/** Formats an ISO `YYYY-MM-DD` date as `MM/DD/YY` for display/print. */
export function formatDisplayDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate ?? '');
  if (!match) return isoDate;
  const [, y, m, d] = match;
  return `${m}/${d}/${y.slice(-2)}`;
}

/**
 * Time for an entry: medication entries require the submitted time (validated
 * by the DTO); sign-without-medication entries fall back to the signing time.
 */
export function resolveEntryTime(
  dto: Pick<CreateMedicationLogEntryDto, 'signOffOnly' | 'timeGiven'>,
  now: Date = new Date(),
): string {
  const submitted = (dto.timeGiven ?? '').trim();
  if (submitted) return submitted;
  if (dto.signOffOnly) return currentTimeString(MED_LOG_TIME_ZONE, now);
  throw new BadRequestException('Time given is required');
}

function generateReadablePassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = randomBytes(12);
  let out = '';
  for (let i = 0; i < 12; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function mapEntry(entry: MedicationLogEntry, canModify = false) {
  return {
    id: entry.id,
    logDate: entry.logDate,
    logDateDisplay: formatDisplayDate(entry.logDate),
    medicationGiven: entry.medicationGiven,
    dosageGiven: entry.dosageGiven,
    timeGiven: entry.timeGiven,
    byName: entry.byName,
    signerName: entry.signerName,
    signerRole: entry.signerRole,
    isSignOff: Boolean(entry.isSignOff),
    hasSignature: Boolean(entry.signature),
    voidedAt: entry.voidedAt,
    voidReason: entry.voidReason,
    createdAt: entry.createdAt,
    canModify,
  };
}

@Injectable()
export class MedicationSupportService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(MedicationLogEntry)
    private readonly entryRepo: Repository<MedicationLogEntry>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private async assertAdminPatient(
    patientId: string,
    user: AuthTokenPayload,
  ): Promise<Patient> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new ForbiddenException('Organization required');
    }
    const patient = await this.patientRepo.findOne({
      where: { id: patientId, orgId, deletedAt: IsNull() },
    });
    if (!patient) {
      throw new NotFoundException('Client not found');
    }
    return patient;
  }

  private async assertStaffPatient(
    patientId: string,
    user: AuthTokenPayload,
  ): Promise<Patient> {
    const patient = await this.assertAdminPatient(patientId, user);
    if (user.role === Roles.DSP) {
      if (!user.id) {
        throw new ForbiddenException('Access Denied');
      }
      const runningVisit = await this.visitRepo.findOne({
        where: {
          clientId: patient.id,
          dspId: user.id,
          orgId: patient.orgId,
          status: SHIFT_STATUS.RUNNING,
        },
      });
      if (!runningVisit) {
        throw new ForbiddenException(
          'Medication log can only be updated during your current shift for this client',
        );
      }
    }
    return patient;
  }

  private async actorDisplayName(user: AuthTokenPayload): Promise<string> {
    if (!user.id) return user.email ?? 'Staff';
    const actor = await this.userRepo.findOne({
      where: { id: user.id },
      select: ['id', 'firstName', 'lastName', 'email'],
    });
    const name = `${actor?.firstName ?? ''} ${actor?.lastName ?? ''}`.trim();
    return name || actor?.email || user.email || 'Staff';
  }

  private assertSignature(signature: string | undefined): string {
    const value = signature?.trim() ?? '';
    if (
      !value.startsWith('data:image/png;base64,') &&
      !value.startsWith('data:image/jpeg;base64,')
    ) {
      throw new BadRequestException('A digital signature is required');
    }
    if (value.length > 400_000) {
      throw new BadRequestException('Signature is too large');
    }
    return value;
  }

  private applyEntryFields(
    entry: MedicationLogEntry,
    dto: CreateMedicationLogEntryDto,
  ) {
    const isSignOff = Boolean(dto.signOffOnly);
    entry.medicationGiven = isSignOff ? '' : (dto.medicationGiven ?? '').trim();
    entry.dosageGiven = isSignOff ? '' : (dto.dosageGiven ?? '').trim();
    // Keep the originally recorded sign-off time when an edit leaves it blank.
    const submittedTime = (dto.timeGiven ?? '').trim();
    entry.timeGiven =
      !submittedTime && isSignOff && entry.timeGiven?.trim()
        ? entry.timeGiven
        : resolveEntryTime(dto);
    entry.byName = dto.byName.trim();
    entry.signature = this.assertSignature(dto.signature);
    entry.isSignOff = isSignOff;
  }

  private staffOwnsEntry(
    entry: MedicationLogEntry,
    user: AuthTokenPayload,
  ): boolean {
    return Boolean(
      user.id && entry.createdByUserId === user.id && !entry.voidedAt,
    );
  }

  private publicOwnsEntry(
    entry: MedicationLogEntry,
    session: MedSupportSessionPayload,
  ): boolean {
    return (
      !entry.voidedAt &&
      entry.signerName === session.signerName &&
      entry.signerRole === session.signerRole
    );
  }

  private assertStaffOwnsEntry(
    entry: MedicationLogEntry,
    user: AuthTokenPayload,
  ) {
    if (!this.staffOwnsEntry(entry, user)) {
      throw new ForbiddenException(
        'You can only edit or remove medication entries you added',
      );
    }
  }

  private assertPublicOwnsEntry(
    entry: MedicationLogEntry,
    session: MedSupportSessionPayload,
  ) {
    if (!this.publicOwnsEntry(entry, session)) {
      throw new ForbiddenException(
        'You can only edit or remove medication entries you added',
      );
    }
  }

  private async findByAccessToken(accessToken: string): Promise<Patient> {
    const patient = await this.patientRepo.findOne({
      where: {
        medicationSupportAccessToken: accessToken,
        deletedAt: IsNull(),
      },
    });
    if (
      !patient ||
      !patient.medicationSupportRequired ||
      !patient.medicationSupportPasswordHash
    ) {
      throw new NotFoundException('Medication support link not found');
    }
    return patient;
  }

  async getAccessStatus(patientId: string, user: AuthTokenPayload) {
    const patient = await this.assertAdminPatient(patientId, user);
    return {
      medicationSupportRequired: patient.medicationSupportRequired,
      hasPassword: Boolean(patient.medicationSupportPasswordHash),
      tokenPresent: Boolean(patient.medicationSupportAccessToken),
      accessToken: patient.medicationSupportAccessToken,
      urlPath: patient.medicationSupportAccessToken
        ? `/medication-support/${patient.medicationSupportAccessToken}`
        : null,
      passwordUpdatedAt: patient.medicationSupportPasswordUpdatedAt,
    };
  }

  /**
   * Persists the client flag on its own so the admin can generate a shared link
   * without saving the whole client form. Disabling destroys the link/password.
   */
  async setEnabled(
    patientId: string,
    enabled: boolean,
    user: AuthTokenPayload,
  ) {
    const patient = await this.assertAdminPatient(patientId, user);
    await this.patientRepo.update(patient.id, {
      medicationSupportRequired: enabled,
      updatedBy: user.id ?? null,
      ...(enabled
        ? {}
        : {
            medicationSupportAccessToken: null,
            medicationSupportPasswordHash: null,
            medicationSupportPasswordUpdatedAt: null,
          }),
    });
    return this.getAccessStatus(patientId, user);
  }

  async generateAccess(patientId: string, user: AuthTokenPayload) {
    const patient = await this.assertAdminPatient(patientId, user);

    const password = generateReadablePassword();
    const passwordHash = await bcrypt.hash(password, 10);
    const accessToken = patient.medicationSupportAccessToken ?? randomUUID();

    await this.patientRepo.update(patient.id, {
      medicationSupportAccessToken: accessToken,
      medicationSupportPasswordHash: passwordHash,
      medicationSupportPasswordUpdatedAt: new Date(),
      updatedBy: user.id ?? null,
    });

    return {
      accessToken,
      urlPath: `/medication-support/${accessToken}`,
      password,
      passwordUpdatedAt: new Date(),
    };
  }

  async revokeAccess(patientId: string, user: AuthTokenPayload) {
    const patient = await this.assertAdminPatient(patientId, user);
    await this.patientRepo.update(patient.id, {
      medicationSupportPasswordHash: null,
      medicationSupportPasswordUpdatedAt: null,
      // Rotate token so old shared links stop resolving even if password was leaked
      medicationSupportAccessToken: null,
      updatedBy: user.id ?? null,
    });
    return { revoked: true };
  }

  async createPublicSession(
    accessToken: string,
    dto: CreateMedSupportSessionDto,
  ) {
    const patient = await this.findByAccessToken(accessToken);
    const ok = await bcrypt.compare(
      dto.password,
      patient.medicationSupportPasswordHash as string,
    );
    if (!ok) {
      throw new UnauthorizedException('Invalid password');
    }

    const payload: MedSupportSessionPayload = {
      typ: MED_SUPPORT_JWT_TYP,
      patientId: patient.id,
      orgId: patient.orgId,
      accessToken,
      signerName: dto.name.trim(),
      signerRole: dto.role,
    };

    const jwtOpts = this.configService.get<IJwtOptions>('jwt');
    const sessionToken = this.jwtService.sign(payload, {
      expiresIn: '12h',
      ...(jwtOpts?.jwtSecret ? { secret: jwtOpts.jwtSecret } : {}),
    });

    return {
      sessionToken,
      expiresIn: '12h',
      clientFirstName: patient.firstName ?? 'Client',
      signerName: payload.signerName,
      signerRole: payload.signerRole,
    };
  }

  private assertSessionPatient(
    session: MedSupportSessionPayload,
    accessToken: string,
  ) {
    if (session.accessToken !== accessToken) {
      throw new UnauthorizedException('Session does not match this link');
    }
  }

  async getTodayPublic(
    accessToken: string,
    session: MedSupportSessionPayload,
    date?: string,
  ) {
    this.assertSessionPatient(session, accessToken);
    const patient = await this.findByAccessToken(accessToken);
    if (patient.id !== session.patientId || patient.orgId !== session.orgId) {
      throw new UnauthorizedException('Invalid session for this client');
    }
    const logDate = normalizeDateParam(date);
    const entries = await this.entryRepo.find({
      where: {
        patientId: patient.id,
        orgId: patient.orgId,
        logDate,
      },
      order: { createdAt: 'ASC' },
    });

    const today = todayDateString();
    return {
      logDate,
      logDateDisplay: formatDisplayDate(logDate),
      isToday: logDate === today,
      clientFirstName: patient.firstName ?? 'Client',
      entries: entries.map((entry) =>
        mapEntry(entry, this.publicOwnsEntry(entry, session)),
      ),
    };
  }

  async getPrintPayload(
    accessToken: string,
    session: MedSupportSessionPayload,
    date?: string,
  ) {
    return this.getTodayPublic(accessToken, session, date);
  }

  async createPublicEntry(
    accessToken: string,
    session: MedSupportSessionPayload,
    dto: CreateMedicationLogEntryDto,
  ) {
    this.assertSessionPatient(session, accessToken);
    const patient = await this.findByAccessToken(accessToken);
    if (patient.id !== session.patientId) {
      throw new UnauthorizedException('Invalid session for this client');
    }

    const isSignOff = Boolean(dto.signOffOnly);
    const signature = this.assertSignature(dto.signature);

    const entry = this.entryRepo.create({
      orgId: patient.orgId,
      patientId: patient.id,
      logDate: todayDateString(),
      medicationGiven: isSignOff ? '' : (dto.medicationGiven ?? '').trim(),
      dosageGiven: isSignOff ? '' : (dto.dosageGiven ?? '').trim(),
      timeGiven: resolveEntryTime(dto),
      byName: dto.byName.trim(),
      signerName: session.signerName,
      signerRole: session.signerRole,
      signerPhone: null,
      signature,
      isSignOff,
      createdByUserId: null,
      voidedAt: null,
      voidedBy: null,
      voidReason: null,
    });
    const saved = await this.entryRepo.save(entry);
    return mapEntry(saved, true);
  }

  async updatePublicEntry(
    accessToken: string,
    session: MedSupportSessionPayload,
    entryId: string,
    dto: CreateMedicationLogEntryDto,
  ) {
    this.assertSessionPatient(session, accessToken);
    const patient = await this.findByAccessToken(accessToken);
    if (patient.id !== session.patientId) {
      throw new UnauthorizedException('Invalid session for this client');
    }
    const entry = await this.entryRepo.findOne({
      where: {
        id: entryId,
        patientId: patient.id,
        orgId: patient.orgId,
      },
    });
    if (!entry) {
      throw new NotFoundException('Entry not found');
    }
    this.assertPublicOwnsEntry(entry, session);
    this.applyEntryFields(entry, dto);
    const saved = await this.entryRepo.save(entry);
    return mapEntry(saved, true);
  }

  async deletePublicEntry(
    accessToken: string,
    session: MedSupportSessionPayload,
    entryId: string,
  ) {
    this.assertSessionPatient(session, accessToken);
    const patient = await this.findByAccessToken(accessToken);
    if (patient.id !== session.patientId) {
      throw new UnauthorizedException('Invalid session for this client');
    }
    const entry = await this.entryRepo.findOne({
      where: {
        id: entryId,
        patientId: patient.id,
        orgId: patient.orgId,
      },
    });
    if (!entry) {
      throw new NotFoundException('Entry not found');
    }
    this.assertPublicOwnsEntry(entry, session);
    await this.entryRepo.remove(entry);
    return { deleted: true };
  }

  async createStaffEntry(
    patientId: string,
    user: AuthTokenPayload,
    dto: CreateMedicationLogEntryDto,
  ) {
    const patient = await this.assertStaffPatient(patientId, user);
    if (!patient.medicationSupportRequired) {
      throw new BadRequestException(
        'Medication support is not enabled for this client',
      );
    }
    const isSignOff = Boolean(dto.signOffOnly);
    const signature = this.assertSignature(dto.signature);
    const signerName = await this.actorDisplayName(user);

    const entry = this.entryRepo.create({
      orgId: patient.orgId,
      patientId: patient.id,
      logDate: todayDateString(),
      medicationGiven: isSignOff ? '' : (dto.medicationGiven ?? '').trim(),
      dosageGiven: isSignOff ? '' : (dto.dosageGiven ?? '').trim(),
      timeGiven: resolveEntryTime(dto),
      byName: dto.byName.trim() || signerName,
      signerName,
      signerRole: MedicationSignerRole.INTERNAL_DSP,
      signerPhone: null,
      signature,
      isSignOff,
      createdByUserId: user.id ?? null,
      voidedAt: null,
      voidedBy: null,
      voidReason: null,
    });
    const saved = await this.entryRepo.save(entry);
    return mapEntry(saved, true);
  }

  async updateStaffEntry(
    patientId: string,
    entryId: string,
    user: AuthTokenPayload,
    dto: CreateMedicationLogEntryDto,
  ) {
    const patient = await this.assertStaffPatient(patientId, user);
    const entry = await this.entryRepo.findOne({
      where: {
        id: entryId,
        patientId: patient.id,
        orgId: patient.orgId,
      },
    });
    if (!entry) {
      throw new NotFoundException('Entry not found');
    }
    this.assertStaffOwnsEntry(entry, user);
    this.applyEntryFields(entry, dto);
    if (!entry.byName.trim()) {
      entry.byName = await this.actorDisplayName(user);
    }
    const saved = await this.entryRepo.save(entry);
    return mapEntry(saved, true);
  }

  async deleteStaffEntry(
    patientId: string,
    entryId: string,
    user: AuthTokenPayload,
  ) {
    const patient = await this.assertStaffPatient(patientId, user);
    const entry = await this.entryRepo.findOne({
      where: {
        id: entryId,
        patientId: patient.id,
        orgId: patient.orgId,
      },
    });
    if (!entry) {
      throw new NotFoundException('Entry not found');
    }
    this.assertStaffOwnsEntry(entry, user);
    await this.entryRepo.remove(entry);
    return { deleted: true };
  }

  async listAdminEntries(
    patientId: string,
    user: AuthTokenPayload,
    date?: string,
  ) {
    const patient = await this.assertStaffPatient(patientId, user);
    const logDate = normalizeDateParam(date);
    const entries = await this.entryRepo.find({
      where: {
        patientId: patient.id,
        orgId: patient.orgId,
        logDate,
      },
      order: { createdAt: 'ASC' },
    });
    return {
      logDate,
      logDateDisplay: formatDisplayDate(logDate),
      isToday: logDate === todayDateString(),
      clientFirstName: patient.firstName ?? 'Client',
      entries: entries.map((entry) =>
        mapEntry(entry, this.staffOwnsEntry(entry, user)),
      ),
    };
  }

  async voidEntry(
    patientId: string,
    entryId: string,
    user: AuthTokenPayload,
    dto: VoidMedicationLogEntryDto,
  ) {
    const patient = await this.assertAdminPatient(patientId, user);
    const entry = await this.entryRepo.findOne({
      where: {
        id: entryId,
        patientId: patient.id,
        orgId: patient.orgId,
      },
    });
    if (!entry) {
      throw new NotFoundException('Entry not found');
    }
    if (entry.voidedAt) {
      throw new BadRequestException('Entry is already voided');
    }
    entry.voidedAt = new Date();
    entry.voidedBy = user.id ?? null;
    entry.voidReason = dto.reason?.trim() || null;
    const saved = await this.entryRepo.save(entry);
    return mapEntry(saved, false);
  }
}
