import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { successResponse } from '@common/utils';
import { FilesService } from '@modules/files/files.service';
import { MailService } from '@shared/mail/mail.service';
import { User } from '@modules/user/entities/user.entity';
import { IsNull, Repository, In } from 'typeorm';
import { SendShiftFormDto } from './dto/send-shift-form.dto';
import {
  CarePlanLabelItem,
  Patient,
} from './entities/patient.entity';
import { applyLegacyCarePlanTiming } from './care-plan-timing.util';
import {
  generateShiftFormPdf,
  ShiftFormPdfClientInfo,
} from './shift-form-pdf.generator';
import {
  SystemConfig,
  SystemConfigCategory,
} from '@modules/system-config/entities/system-config.entity';
import { oneSummaryCategoryKeysFromConfigs } from '@modules/shift-care-plan/shift-care-plan-section-summary.util';

function normalizeCarePlanLabelsForPdf(raw: unknown): CarePlanLabelItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is CarePlanLabelItem =>
        item != null &&
        typeof item === 'object' &&
        'label' in item &&
        Boolean((item as CarePlanLabelItem).label),
    )
    .map((raw) => {
      const item = applyLegacyCarePlanTiming(raw);
      return {
        ...item,
        actionable: item.actionable ?? false,
        category: item.category ?? 'CHECKLIST',
      };
    });
}

@Injectable()
export class ShiftFormDispatchService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly mailService: MailService,
    private readonly filesService: FilesService,
    @InjectRepository(SystemConfig)
    private readonly systemConfigRepository: Repository<SystemConfig>,
  ) {}

  async sendShiftFormToDsps(
    patientId: string,
    orgId: string,
    dto: SendShiftFormDto,
    adminUserId: string,
  ) {
    const adminUser = await this.userRepository.findOne({
      where: { id: adminUserId, deletedAt: IsNull() },
    });
    const adminName =
      `${adminUser?.firstName ?? ''} ${adminUser?.lastName ?? ''}`.trim() ||
      'Administrator';

    const patient = await this.patientRepository.findOne({
      where: { id: patientId, orgId, deletedAt: IsNull() },
      relations: { caregiverPatients: { dsp: true } },
    });

    if (!patient) {
      throw new NotFoundException('Client not found.');
    }

    const assignedDspIds = new Set(
      (patient.caregiverPatients ?? [])
        .filter((cp) => !cp.deletedAt)
        .map((cp) => cp.userId),
    );

    const invalidIds = dto.dspIds.filter((id) => !assignedDspIds.has(id));
    if (invalidIds.length > 0) {
      throw new BadRequestException(
        'One or more selected DSPs are not assigned to this client.',
      );
    }

    const dsps = await this.userRepository.find({
      where: {
        id: In(dto.dspIds),
        deletedAt: IsNull(),
      },
    });

    if (dsps.length !== dto.dspIds.length) {
      throw new BadRequestException('One or more selected DSPs were not found.');
    }

    const dspsWithoutEmail = dsps.filter((dsp) => !dsp.email?.trim());
    if (dspsWithoutEmail.length > 0) {
      const names = dspsWithoutEmail
        .map((d) =>
          `${d.firstName ?? ''} ${d.lastName ?? ''}`.trim() || 'Unknown',
        )
        .join(', ');
      throw new BadRequestException(
        `The following DSP(s) do not have an email address on file: ${names}`,
      );
    }

    const clientName =
      `${patient.firstName ?? ''} ${patient.lastName ?? ''}`.trim() ||
      'Client';

    const clientInfo: ShiftFormPdfClientInfo = {
      fullName: clientName,
      address: patient.address,
      phone: patient.phone,
      primaryContactName: patient.primaryContactName,
      primaryContactPhone: patient.primaryContactPhone,
    };

    const carePlanLabels = normalizeCarePlanLabelsForPdf(
      patient.carePlanLabels,
    );

    const categoryConfigs = await this.systemConfigRepository.find({
      where: { orgId, category: SystemConfigCategory.CARE_PLAN_CATEGORY },
    });

    const pdfBuffer = await generateShiftFormPdf({
      client: clientInfo,
      carePlanLabels,
      oneSummaryCategories: oneSummaryCategoryKeysFromConfigs(categoryConfigs),
    });

    if (!pdfBuffer?.length) {
      throw new BadRequestException(
        'Shift form PDF could not be generated for this client.',
      );
    }

    const safeClientSlug = clientName
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    const filename = `shift-form-${safeClientSlug || 'client'}.pdf`;

    const savedFile = await this.filesService.saveShiftFormPdf({
      orgId,
      uploadedByUserId: adminUserId,
      patientId: patient.id,
      filename,
      buffer: pdfBuffer,
    });

    const downloadUrl = await this.filesService.getSignedUrlForEmail(savedFile);

    const sentTo: string[] = [];

    for (const dsp of dsps) {
      const dspName =
        `${dsp.firstName ?? ''} ${dsp.lastName ?? ''}`.trim() || 'DSP';
      await this.mailService.sendShiftFormMail({
        to: dsp.email as string,
        dspName,
        clientName,
        adminName,
        filename,
        downloadUrl,
      });
      sentTo.push(dsp.email as string);
    }

    return successResponse(
      {
        clientId: patientId,
        clientName,
        sentCount: sentTo.length,
        sentTo,
        fileId: savedFile.id,
        downloadUrl,
      },
      `Shift form sent to ${sentTo.length} DSP(s).`,
    );
  }
}
