import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { SHIFT_STATUS } from '@common/constants';
import {
  MileageReviewStatus,
  Visit,
} from '@modules/visit/entities/visit.entity';
import {
  BILLING_NOT_READY_CODE,
  FlaggedTimesheet,
  buildBillingNotReadyMessage,
  buildFlaggedTimesheet,
  getBillingReadinessIssues,
} from '@modules/visit/billing-readiness.util';
import { TimeCardAdjustmentRequest } from '@modules/time-card-adjustment/entities/time-card-adjustment-request.entity';
import { TimeCardAdjustmentRequestSource } from '@modules/time-card-adjustment/entities/time-card-adjustment-request-source.enum';
import { TimeCardAdjustmentStatus } from '@modules/time-card-adjustment/entities/time-card-adjustment-status.enum';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { eXPRESBillingCsvDto } from './dto/eXPRES-billing-csv.dto';
import {
  CreateeXPRESDestinationMappingDto,
  CreateeXPRESTemplateDto,
  UpdateeXPRESDestinationMappingDto,
  UpdateeXPRESTemplateDto,
  eXPRES_CLASSIFICATIONS,
} from './dto/eXPRES-template.dto';
import { eXPRESExportQueryDto } from './dto/eXPRES-export-query.dto';
import { eXPRESDestinationMapping } from './entities/eXPRES-destination-mapping.entity';
import { eXPRESTemplate } from './entities/eXPRES-template.entity';
import {
  eXPRESColumnLayoutItem,
  fieldMappingsFromColumnLayout,
  validateColumnLayout,
} from './eXPRES-column-layout';
import {
  buildeXPRESCsv,
  calculateMileageUnits,
  calculateServiceUnits,
  calculateServiceUnitsByInterval,
  eXPRES_INTERNAL_VALUES,
  synthesizeColumnLayout,
} from './eXPRES-export.util';

export const EXPRES_BILLING_DISPLAY_NAME = 'eXPRES';

const SHIFT_LOG_STATE = {
  START: 'START',
  END: 'END',
  SUBMITTED: 'SUBMITTED',
} as const;

// TypeORM only rewrites `alias.property` references that are followed by a
// space, `=`, `)`, `,` or end of string, so `visit.startedAt::date` would reach
// Postgres unresolved. Keep the cast in `CAST(... AS date)` form.
const VISIT_DATE_EXPRESSION =
  'COALESCE(visit.dateOfService, CAST(visit.startedAt AS date))';

@Injectable()
export class IntegrationsService {
  constructor(
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(eXPRESTemplate)
    private readonly templateRepository: Repository<eXPRESTemplate>,
    @InjectRepository(eXPRESDestinationMapping)
    private readonly mappingRepository: Repository<eXPRESDestinationMapping>,
    private readonly dataSource: DataSource,
  ) {}

  async geteXPRESExportRows(orgId: string, query: eXPRESExportQueryDto) {
    if (
      query.startDate &&
      query.endDate &&
      query.startDate.slice(0, 10) > query.endDate.slice(0, 10)
    ) {
      throw new BadRequestException('startDate must not be after endDate.');
    }

    const qb = this.visitRepository
      .createQueryBuilder('visit')
      .leftJoinAndSelect('visit.patient', 'patient')
      .leftJoinAndSelect('visit.dsp', 'dsp')
      .leftJoinAndSelect('visit.breakIntervals', 'breakIntervals')
      .leftJoinAndSelect('visit.careSession', 'careSession')
      .leftJoinAndSelect('careSession.intervals', 'staffingIntervals')
      .leftJoinAndSelect('visit.shiftLogHistory', 'shiftLogHistory')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere(
        '(visit.status = :approved OR visit.mileageReviewStatus = :mileageApproved)',
        {
          approved: SHIFT_STATUS.APPROVED,
          mileageApproved: MileageReviewStatus.APPROVED,
        },
      )
      .andWhere('visit.isAdminOnly = false');

    const clientIds = query.clientId ?? query['clientId[]'];
    const dspIds = query.dspId ?? query['dspId[]'];
    if (clientIds?.length) {
      qb.andWhere('visit.clientId IN (:...clientIds)', { clientIds });
    }
    if (dspIds?.length) {
      qb.andWhere('visit.dspId IN (:...dspIds)', { dspIds });
    }
    if (query.startDate) {
      qb.andWhere(`${VISIT_DATE_EXPRESSION} >= :startDate`, {
        startDate: query.startDate.slice(0, 10),
      });
    }
    if (query.endDate) {
      qb.andWhere(`${VISIT_DATE_EXPRESSION} <= :endDate`, {
        endDate: query.endDate.slice(0, 10),
      });
    }
    const visitIds = query.visitId ?? query['visitId[]'];
    if (visitIds?.length) {
      qb.andWhere('visit.id IN (:...visitIds)', { visitIds });
    }

    const visits = await qb.orderBy('visit.startedAt', 'ASC').getMany();
    const rows: Array<{
      visitId: string;
      rowType: 'service' | 'mileage';
      clientId: string;
      clientName: string;
      dspId: string;
      dspName: string;
      date: string;
      externalValue: string;
      internalValue: string;
      units: number;
      gpsIn: string;
      gpsOut: string;
      clockIn: string;
      clockOut: string;
    }> = [];
    let unclassifiedCount = 0;

    for (const visit of visits) {
      if (visit.isAdminOnly) continue;
      const { geoIn, geoOut } = this.getGeoInOut(visit);
      const common = {
        visitId: visit.id,
        clientId: visit.clientId,
        clientName: this.fullName(
          visit.patient?.firstName,
          visit.patient?.lastName,
        ),
        dspId: visit.dspId,
        dspName: this.fullName(visit.dsp?.firstName, visit.dsp?.lastName),
        date: this.visitDate(visit),
        gpsIn: geoIn,
        gpsOut: geoOut,
        clockIn: visit.startedAt ? new Date(visit.startedAt).toISOString() : '',
        clockOut: visit.endedAt ? new Date(visit.endedAt).toISOString() : '',
      };

      if (visit.status === SHIFT_STATUS.APPROVED) {
        const sessionIntervals = visit.careSession?.intervals ?? [];
        if (sessionIntervals.length > 0) {
          const slices = calculateServiceUnitsByInterval(
            visit,
            visit.breakIntervals,
            sessionIntervals,
          );
          if (slices.length === 0) {
            unclassifiedCount += 1;
          } else {
            for (const slice of slices) {
              rows.push({
                ...common,
                rowType: 'service',
                externalValue: slice.code,
                internalValue: eXPRES_INTERNAL_VALUES[slice.code] ?? slice.code,
                units: slice.units,
              });
            }
          }
        } else {
          const code = visit.eXPRESServiceClassification;
          if (!code) {
            unclassifiedCount += 1;
          } else {
            rows.push({
              ...common,
              rowType: 'service',
              externalValue: code,
              internalValue: eXPRES_INTERNAL_VALUES[code],
              units: calculateServiceUnits(visit, visit.breakIntervals),
            });
          }
        }
      }

      if (visit.mileageReviewStatus === MileageReviewStatus.APPROVED) {
        const code = visit.eXPRESMileageClassification;
        if (!code) {
          unclassifiedCount += 1;
        } else {
          rows.push({
            ...common,
            rowType: 'mileage',
            externalValue: code,
            internalValue: eXPRES_INTERNAL_VALUES[code],
            units: calculateMileageUnits(visit.mileageAmount),
          });
        }
      }
    }

    return { rows, unclassifiedCount };
  }

  async listTemplates(orgId: string, archived = false) {
    const templates = await this.templateRepository.find({
      where: archived ? { orgId, deletedAt: Not(IsNull()) } : { orgId },
      relations: { destinationMappings: true },
      order: { createdAt: 'DESC' },
      withDeleted: archived,
    });
    return templates.map((template) => this.serializeTemplate(template));
  }

  async listBillingExportTargets(orgId: string) {
    const templates = await this.templateRepository.find({
      where: { orgId, displayOnBilling: true },
      relations: { destinationMappings: true },
      order: { updatedAt: 'DESC' },
    });

    return templates
      .map((template) => this.serializeTemplate(template))
      .filter((template) => template.columnLayout.length > 0)
      .map((template) => ({
        partnerKey: 'eXPRES' as const,
        displayName: EXPRES_BILLING_DISPLAY_NAME,
        templateId: template.id,
      }));
  }

  async exporteXPRESBillingCsv(orgId: string, dto: eXPRESBillingCsvDto) {
    const [template] = await this.templateRepository.find({
      where: { orgId, displayOnBilling: true },
      relations: { destinationMappings: true },
      order: { updatedAt: 'DESC' },
      take: 1,
    });
    const serialized = template ? this.serializeTemplate(template) : null;
    if (!template || !serialized?.columnLayout.length) {
      throw new BadRequestException(
        'No integration export is configured for the Billing screen.',
      );
    }

    const readiness = await this.getBillingReadiness(orgId, dto.visitIds);
    if (readiness.flagged.length > 0 && !dto.excludeFlagged) {
      throw new UnprocessableEntityException({
        code: BILLING_NOT_READY_CODE,
        message: buildBillingNotReadyMessage(
          readiness.flagged,
          dto.visitIds.length,
        ),
        flagged: readiness.flagged,
        validCount: dto.visitIds.length - readiness.flagged.length,
        flaggedCount: readiness.flagged.length,
      });
    }
    const flaggedIds = new Set(readiness.flagged.map((item) => item.visitId));
    const exportVisitIds = dto.visitIds.filter((id) => !flaggedIds.has(id));
    if (exportVisitIds.length === 0) {
      throw new UnprocessableEntityException({
        code: BILLING_NOT_READY_CODE,
        message: `None of the selected timesheets are ready to bill. ${buildBillingNotReadyMessage(readiness.flagged, dto.visitIds.length)}`,
        flagged: readiness.flagged,
        validCount: 0,
        flaggedCount: readiness.flagged.length,
      });
    }

    const { rows, unclassifiedCount } = await this.geteXPRESExportRows(orgId, {
      visitId: exportVisitIds,
      clientId: dto.clientId,
      dspId: dto.dspId,
      startDate: dto.startDate,
      endDate: dto.endDate,
    });

    if (rows.length === 0) {
      throw new BadRequestException('No exportable integration rows found.');
    }

    const csv = buildeXPRESCsv(rows, {
      fieldMappings: serialized.fieldMappings,
      columnLayout: serialized.columnLayout,
    });
    const stamp = new Date()
      .toISOString()
      .replace(/[-:TZ.]/g, '')
      .slice(0, 14);

    return {
      partnerKey: 'eXPRES' as const,
      displayName: EXPRES_BILLING_DISPLAY_NAME,
      filename: `${EXPRES_BILLING_DISPLAY_NAME}_Export_${stamp}.csv`,
      csv,
      rowCount: rows.length,
      unclassifiedCount,
      excludedCount: readiness.flagged.length,
      excluded: readiness.flagged,
    };
  }

  /**
   * Shared billing readiness for the selected timesheets (same rule as
   * approval, the Ready to Bill report and the Review CSV export). Only shifts
   * approved for billing are checked: mileage-only rows keep their own review.
   */
  async getBillingReadiness(
    orgId: string,
    visitIds: string[],
  ): Promise<{ flagged: FlaggedTimesheet[] }> {
    const uniqueIds = Array.from(new Set(visitIds ?? []));
    if (uniqueIds.length === 0) return { flagged: [] };

    const visits = await this.visitRepository.find({
      where: { id: In(uniqueIds), orgId },
      relations: ['patient', 'dsp', 'shiftLogHistory'],
    });
    // Admin-only shifts never produce eXPRES rows, so they are not checked.
    const approved = visits.filter(
      (visit) => visit.status === SHIFT_STATUS.APPROVED && !visit.isAdminOnly,
    );
    if (approved.length === 0) return { flagged: [] };

    const pendingRows = await this.dataSource
      .getRepository(TimeCardAdjustmentRequest)
      .find({
        where: {
          visitId: In(approved.map((visit) => visit.id)),
          status: TimeCardAdjustmentStatus.PENDING,
          requestSource: TimeCardAdjustmentRequestSource.CLOCK_OUT,
        },
        select: { id: true, visitId: true },
      });
    const pendingIds = new Set(pendingRows.map((row) => row.visitId));

    const flagged: FlaggedTimesheet[] = [];
    for (const visit of approved) {
      const issues = getBillingReadinessIssues(visit, {
        hasPendingClockoutChange: pendingIds.has(visit.id),
      });
      if (issues.length > 0) {
        flagged.push(buildFlaggedTimesheet(visit, issues));
      }
    }
    return { flagged };
  }

  async createTemplate(orgId: string, dto: CreateeXPRESTemplateDto) {
    const { columnLayout, fieldMappings } = this.resolveLayoutInput(dto);
    if (dto.displayOnBilling && columnLayout.length === 0) {
      throw new BadRequestException(
        'Save a column layout before displaying this export on Billing.',
      );
    }
    return this.dataSource.transaction(async (manager) => {
      const templateRepo = manager.getRepository(eXPRESTemplate);
      const template = await templateRepo.save(
        templateRepo.create({
          orgId,
          name: dto.name.trim(),
          displayOnBilling: Boolean(dto.displayOnBilling),
          columnLayout: columnLayout as unknown as Array<
            Record<string, unknown>
          >,
        }),
      );
      await this.replaceMappings(
        manager.getRepository(eXPRESDestinationMapping),
        template,
        fieldMappings,
      );
      if (template.displayOnBilling) {
        await this.clearOtherBillingDisplayFlags(
          templateRepo,
          orgId,
          template.id,
        );
      }
      return this.getTemplateOrThrow(orgId, template.id, manager);
    });
  }

  async updateTemplate(
    orgId: string,
    id: string,
    dto: UpdateeXPRESTemplateDto,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const templateRepo = manager.getRepository(eXPRESTemplate);
      const mappingRepo = manager.getRepository(eXPRESDestinationMapping);
      const template = await this.getTemplateEntityOrThrow(
        orgId,
        id,
        templateRepo,
      );
      if (dto.name !== undefined) template.name = dto.name.trim();

      const touchingLayout =
        dto.columnLayout !== undefined || dto.fieldMappings !== undefined;
      let nextLayoutLength = 0;
      if (touchingLayout) {
        const resolved = this.resolveLayoutInput({
          columnLayout: dto.columnLayout,
          fieldMappings:
            dto.fieldMappings ??
            Object.fromEntries(
              (
                await mappingRepo.find({
                  where: { orgId, templateId: id },
                })
              ).map((mapping) => [
                mapping.destinationField,
                mapping.externalValue,
              ]),
            ),
        });
        template.columnLayout = resolved.columnLayout;
        await this.replaceMappings(
          mappingRepo,
          template,
          resolved.fieldMappings,
        );
        nextLayoutLength = resolved.columnLayout.length;
      }

      if (dto.displayOnBilling !== undefined) {
        if (dto.displayOnBilling) {
          const layoutCount = touchingLayout
            ? nextLayoutLength
            : synthesizeColumnLayout(
                Object.fromEntries(
                  (
                    await mappingRepo.find({
                      where: { orgId, templateId: id },
                    })
                  ).map((mapping) => [
                    mapping.destinationField,
                    mapping.externalValue,
                  ]),
                ),
                (template.columnLayout as eXPRESColumnLayoutItem[] | null) ??
                  null,
              ).length;
          if (layoutCount === 0) {
            throw new BadRequestException(
              'Save a column layout before displaying this export on Billing.',
            );
          }
        }
        template.displayOnBilling = dto.displayOnBilling;
      }

      if (dto.clearFile) {
        this.clearTemplateFileFields(template);
      }

      await templateRepo.save(template);
      if (template.displayOnBilling) {
        await this.clearOtherBillingDisplayFlags(templateRepo, orgId, id);
      }
      return this.getTemplateOrThrow(orgId, id, manager);
    });
  }

  async removeTemplate(orgId: string, id: string) {
    const template = await this.getTemplateEntityOrThrow(
      orgId,
      id,
      this.templateRepository,
    );
    template.displayOnBilling = false;
    await this.templateRepository.save(template);
    await this.templateRepository.softRemove(template);
    return { id };
  }

  async restoreTemplate(orgId: string, id: string) {
    const template = await this.templateRepository.findOne({
      where: { id, orgId },
      withDeleted: true,
      relations: { destinationMappings: true },
    });
    if (!template || !template.deletedAt) {
      throw new NotFoundException('Archived eXPRES template not found.');
    }
    await this.templateRepository.recover(template);
    return this.getTemplateOrThrow(orgId, id);
  }

  private clearTemplateFileFields(template: eXPRESTemplate) {
    const previousPath = template.filePath;
    template.filePath = null;
    template.fileName = null;
    template.mimeType = null;
    template.fileSize = null;
    if (previousPath) {
      void fs.promises
        .unlink(path.join(process.cwd(), previousPath.replace(/^\/+/, '')))
        .catch(() => undefined);
    }
  }

  async uploadTemplateFile(
    orgId: string,
    id: string,
    file: Express.Multer.File | undefined,
  ) {
    if (!file) throw new BadRequestException('Template file is required.');
    const template = await this.getTemplateEntityOrThrow(
      orgId,
      id,
      this.templateRepository,
    ).catch(async (error: unknown) => {
      await fs.promises.unlink(file.path).catch(() => undefined);
      throw error;
    });
    const allowedExtensions = new Set(['.pdf', '.csv', '.xls', '.xlsx']);
    const allowedMimeTypes = new Set([
      'application/pdf',
      'text/csv',
      'application/csv',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ]);
    const extension = path.extname(file.originalname).toLowerCase();
    if (
      !allowedExtensions.has(extension) ||
      !allowedMimeTypes.has(file.mimetype) ||
      file.size > 10 * 1024 * 1024
    ) {
      await fs.promises.unlink(file.path).catch(() => undefined);
      throw new BadRequestException(
        'Template must be a PDF, CSV, XLS, or XLSX file no larger than 10 MB.',
      );
    }
    const previousPath = template.filePath;
    const uploadsIndex = file.path.replace(/\\/g, '/').lastIndexOf('/uploads/');
    template.filePath =
      uploadsIndex >= 0
        ? file.path.replace(/\\/g, '/').slice(uploadsIndex)
        : `/uploads/${file.filename}`;
    template.fileName = file.originalname;
    template.mimeType = file.mimetype;
    template.fileSize = file.size;
    await this.templateRepository
      .save(template)
      .catch(async (error: unknown) => {
        await fs.promises.unlink(file.path).catch(() => undefined);
        throw error;
      });
    if (previousPath) {
      void fs.promises
        .unlink(path.join(process.cwd(), previousPath.replace(/^\/+/, '')))
        .catch(() => undefined);
    }
    return this.getTemplateOrThrow(orgId, id);
  }

  async listDestinationMappings(orgId: string, templateId: string) {
    await this.getTemplateEntityOrThrow(
      orgId,
      templateId,
      this.templateRepository,
    );
    return this.mappingRepository.find({
      where: { orgId, templateId },
      order: { destinationField: 'ASC' },
    });
  }

  async createDestinationMapping(
    orgId: string,
    templateId: string,
    dto: CreateeXPRESDestinationMappingDto,
  ) {
    await this.getTemplateEntityOrThrow(
      orgId,
      templateId,
      this.templateRepository,
    );
    return this.mappingRepository.save(
      this.mappingRepository.create({ ...dto, orgId, templateId }),
    );
  }

  async updateDestinationMapping(
    orgId: string,
    templateId: string,
    id: string,
    dto: UpdateeXPRESDestinationMappingDto,
  ) {
    const mapping = await this.mappingRepository.findOne({
      where: { id, orgId, templateId },
    });
    if (!mapping) throw new NotFoundException('Destination mapping not found.');
    Object.assign(mapping, dto);
    return this.mappingRepository.save(mapping);
  }

  async removeDestinationMapping(
    orgId: string,
    templateId: string,
    id: string,
  ) {
    const result = await this.mappingRepository.delete({
      id,
      orgId,
      templateId,
    });
    if (!result.affected) {
      throw new NotFoundException('Destination mapping not found.');
    }
    return { id };
  }

  private resolveLayoutInput(dto: {
    columnLayout?: Array<Record<string, unknown>>;
    fieldMappings?: Record<string, string>;
  }): {
    columnLayout: eXPRESColumnLayoutItem[];
    fieldMappings: Record<string, string>;
  } {
    if (dto.columnLayout !== undefined) {
      if (!validateColumnLayout(dto.columnLayout)) {
        throw new BadRequestException('Invalid eXPRES column layout.');
      }
      const columnLayout = synthesizeColumnLayout(
        dto.fieldMappings ?? {},
        dto.columnLayout,
      );
      this.validateExpresCodesInLayout(columnLayout);
      return {
        columnLayout,
        fieldMappings: fieldMappingsFromColumnLayout(columnLayout),
      };
    }

    this.validateFieldMappings(dto.fieldMappings);
    const columnLayout = synthesizeColumnLayout(dto.fieldMappings ?? {});
    return {
      columnLayout,
      fieldMappings: dto.fieldMappings ?? {},
    };
  }

  private validateExpresCodesInLayout(columnLayout: eXPRESColumnLayoutItem[]) {
    for (const column of columnLayout) {
      if (column.kind !== 'expres' || !column.code) continue;
      if (
        !eXPRES_CLASSIFICATIONS.includes(
          column.code as (typeof eXPRES_CLASSIFICATIONS)[number],
        )
      ) {
        throw new BadRequestException(
          `Invalid eXPRES field mapping for "${column.id}".`,
        );
      }
    }
  }

  private validateFieldMappings(fieldMappings?: Record<string, string>) {
    if (!fieldMappings) return;
    for (const [destination, code] of Object.entries(fieldMappings)) {
      if (
        !destination.trim() ||
        !eXPRES_CLASSIFICATIONS.includes(
          code as (typeof eXPRES_CLASSIFICATIONS)[number],
        )
      ) {
        throw new BadRequestException(
          `Invalid eXPRES field mapping for "${destination}".`,
        );
      }
    }
  }

  private async replaceMappings(
    repository: Repository<eXPRESDestinationMapping>,
    template: eXPRESTemplate,
    fieldMappings: Record<string, string>,
  ) {
    await repository.delete({ templateId: template.id, orgId: template.orgId });
    const mappings = Object.entries(fieldMappings).map(
      ([destinationField, externalValue]) =>
        repository.create({
          orgId: template.orgId,
          templateId: template.id,
          destinationField,
          externalValue,
        }),
    );
    if (mappings.length) await repository.save(mappings);
  }

  private async getTemplateOrThrow(
    orgId: string,
    id: string,
    manager = this.dataSource.manager,
  ) {
    const template = await manager.getRepository(eXPRESTemplate).findOne({
      where: { id, orgId },
      relations: { destinationMappings: true },
    });
    if (!template) throw new NotFoundException('eXPRES template not found.');
    return this.serializeTemplate(template);
  }

  private async getTemplateEntityOrThrow(
    orgId: string,
    id: string,
    repository: Repository<eXPRESTemplate>,
  ) {
    const template = await repository.findOne({ where: { id, orgId } });
    if (!template) throw new NotFoundException('eXPRES template not found.');
    return template;
  }

  private async clearOtherBillingDisplayFlags(
    repository: Repository<eXPRESTemplate>,
    orgId: string,
    keepTemplateId: string,
  ) {
    await repository
      .createQueryBuilder()
      .update(eXPRESTemplate)
      .set({ displayOnBilling: false })
      .where('org_id = :orgId', { orgId })
      .andWhere('id != :keepTemplateId', { keepTemplateId })
      .andWhere('display_on_billing = true')
      .execute();
  }

  private serializeTemplate(template: eXPRESTemplate) {
    const fieldMappings = Object.fromEntries(
      (template.destinationMappings ?? []).map((mapping) => [
        mapping.destinationField,
        mapping.externalValue,
      ]),
    );
    const columnLayout = synthesizeColumnLayout(
      fieldMappings,
      (template.columnLayout as eXPRESColumnLayoutItem[] | null) ?? null,
    );
    return {
      id: template.id,
      name: template.name,
      displayOnBilling: Boolean(template.displayOnBilling),
      archivedAt: template.deletedAt ?? null,
      file: template.fileName
        ? {
            name: template.fileName,
            path: template.filePath,
            mimeType: template.mimeType,
            size: template.fileSize,
          }
        : null,
      fieldMappings: fieldMappingsFromColumnLayout(columnLayout),
      columnLayout,
      createdAt: template.createdAt,
      updatedAt: template.updatedAt,
    };
  }

  private fullName(
    firstName: string | null | undefined,
    lastName: string | null | undefined,
  ) {
    return [firstName, lastName].filter(Boolean).join(' ');
  }

  private visitDate(visit: Visit) {
    const value = visit.dateOfService ?? visit.startedAt ?? visit.endedAt;
    if (!value) return '';
    return value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);
  }

  private hasValidGeo(latitude: unknown, longitude: unknown): boolean {
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    if (lat === 0 || lng === 0) return false;
    return true;
  }

  private formatGeo(latitude: unknown, longitude: unknown): string {
    if (!this.hasValidGeo(latitude, longitude)) return '';
    return `${Number(latitude).toFixed(6)}, ${Number(longitude).toFixed(6)}`;
  }

  private getGeoInOut(visit: Visit): { geoIn: string; geoOut: string } {
    const sortedLogs = [...(visit.shiftLogHistory ?? [])].sort(
      (a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
    );
    const startLog = sortedLogs.find(
      (log) => log.status === SHIFT_LOG_STATE.START,
    );
    const endLog =
      sortedLogs.find(
        (log) =>
          log.status === SHIFT_LOG_STATE.END ||
          log.status === SHIFT_LOG_STATE.SUBMITTED,
      ) ?? sortedLogs[sortedLogs.length - 1];

    const geoInFromLog = this.formatGeo(
      startLog?.latitude,
      startLog?.longitude,
    );
    const geoOutFromLog = this.formatGeo(endLog?.latitude, endLog?.longitude);
    const visitGeo = this.formatGeo(visit.latitude, visit.longitude);

    return {
      geoIn: geoInFromLog || visitGeo,
      geoOut: geoOutFromLog || visitGeo,
    };
  }
}
