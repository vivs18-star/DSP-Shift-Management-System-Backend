import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Roles, RbacModule } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthTokenPayload } from '@common/types';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ReportFolder } from './entities/report-folder.entity';
import { SavedReport } from './entities/saved-report.entity';
import {
  SavedReportShare,
  SavedReportShareTargetType,
} from './entities/saved-report-share.entity';
import { CreateReportFolderDto } from './dto/create-report-folder.dto';
import { UpdateReportFolderDto } from './dto/update-report-folder.dto';
import {
  PreviewReportDto,
  ShareSavedReportDto,
  UpsertSavedReportDto,
} from './dto/upsert-saved-report.dto';
import {
  STATIC_REPORT_SOURCES,
  carePlanFieldKey,
  canViewModule,
  filterCatalogForPermissions,
  resolveSourceKey,
  sanitizeDashboardColumns,
  sanitizeDefinition,
  type PermissionMap,
  type ReportDefinition,
  type ReportFieldDef,
  type ReportSourceDef,
} from './report-definition';
import { canSeeSavedReport, isShareAdmin, isSuperAdmin } from './report-access';
import { runShiftsReport } from './report-shifts.runner';
import { runClientsReport, runDspsReport } from './report-entities.runner';
import { Patient } from '@modules/patient/entities/patient.entity';

type Actor = {
  id: string;
  orgId: string;
  role?: string | null;
  roleId?: string | null;
};

@Injectable()
export class SavedReportsService {
  constructor(
    @InjectRepository(ReportFolder)
    private readonly folderRepo: Repository<ReportFolder>,
    @InjectRepository(SavedReport)
    private readonly reportRepo: Repository<SavedReport>,
    @InjectRepository(SavedReportShare)
    private readonly shareRepo: Repository<SavedReportShare>,
    @InjectRepository(RolePermission)
    private readonly permissionRepo: Repository<RolePermission>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(ShiftCarePlanItem)
    private readonly carePlanItemRepo: Repository<ShiftCarePlanItem>,
    @InjectRepository(CareCoordinator)
    private readonly careCoordinatorRepo: Repository<CareCoordinator>,
    @InjectRepository(CareCoordinatorPatient)
    private readonly careCoordinatorPatientRepo: Repository<CareCoordinatorPatient>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
  ) {}

  actorFromUser(user: AuthTokenPayload): Actor {
    if (!user.id || !user.org_id) {
      throw new ForbiddenException('Organization context is required');
    }
    return {
      id: user.id,
      orgId: user.org_id,
      role: user.role,
      roleId: user.role_id,
    };
  }

  async listFolders(actor: Actor) {
    const folders = await this.folderRepo.find({
      where: { orgId: actor.orgId, isActive: true },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    const counts =
      folders.length === 0
        ? []
        : await this.reportRepo
            .createQueryBuilder('report')
            .select('report.folderId', 'folderId')
            .addSelect('COUNT(report.id)', 'count')
            .where('report.folderId IN (:...folderIds)', {
              folderIds: folders.map((folder) => folder.id),
            })
            .groupBy('report.folderId')
            .getRawMany<{ folderId: string; count: string }>();
    const countMap = new Map(
      counts.map((row) => [row.folderId, Number(row.count)]),
    );
    return successResponse(
      folders.map((folder) => ({
        ...folder,
        reportCount: countMap.get(folder.id) ?? 0,
      })),
      'Report folders fetched',
    );
  }

  async createFolder(actor: Actor, dto: CreateReportFolderDto) {
    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('Folder name is required');
    }
    const existing = await this.folderRepo.findOne({
      where: { orgId: actor.orgId, name, isActive: true },
    });
    if (existing) {
      throw new BadRequestException('A folder with this name already exists');
    }
    const folder = await this.folderRepo.save(
      this.folderRepo.create({
        orgId: actor.orgId,
        name,
        sortOrder: dto.sortOrder ?? 0,
        createdBy: actor.id,
      }),
    );
    return successResponse({ ...folder, reportCount: 0 }, 'Folder created');
  }

  async updateFolder(actor: Actor, id: string, dto: UpdateReportFolderDto) {
    const folder = await this.requireFolder(actor.orgId, id);
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) {
        throw new BadRequestException('Folder name is required');
      }
      folder.name = name;
    }
    if (dto.sortOrder !== undefined) {
      folder.sortOrder = dto.sortOrder;
    }
    return successResponse(
      await this.folderRepo.save(folder),
      'Folder updated',
    );
  }

  async deleteFolder(actor: Actor, id: string) {
    const folder = await this.requireFolder(actor.orgId, id);
    const reportCount = await this.reportRepo.count({
      where: { folderId: folder.id },
    });
    if (reportCount > 0) {
      throw new BadRequestException(
        'Move or delete reports before this folder',
      );
    }
    folder.isActive = false;
    await this.folderRepo.save(folder);
    return successResponse({ id: folder.id }, 'Folder deleted');
  }

  async listReports(actor: Actor, folderId?: string) {
    const reports = await this.reportRepo.find({
      where: {
        orgId: actor.orgId,
        ...(folderId ? { folderId } : {}),
      },
      relations: ['shares'],
      order: { updatedAt: 'DESC' },
    });
    const visible = reports.filter((report) =>
      canSeeSavedReport({
        role: actor.role,
        userId: actor.id,
        roleId: actor.roleId,
        createdBy: report.createdBy,
        shares: report.shares,
      }),
    );
    return successResponse(
      visible.map((report) => this.toReportDto(report)),
      'Saved reports fetched',
    );
  }

  async getReport(actor: Actor, id: string) {
    const report = await this.requireVisibleReport(actor, id);
    return successResponse(this.toReportDto(report), 'Saved report fetched');
  }

  async createReport(actor: Actor, dto: UpsertSavedReportDto) {
    if (!dto.folderId || !dto.name?.trim() || !dto.definition) {
      throw new BadRequestException(
        'Folder, name, and definition are required',
      );
    }
    await this.requireFolder(actor.orgId, dto.folderId);
    const catalog = await this.buildCatalog(actor);
    const definition = this.safeSanitize(dto.definition, catalog);
    const report = await this.reportRepo.save(
      this.reportRepo.create({
        orgId: actor.orgId,
        folderId: dto.folderId,
        name: dto.name.trim(),
        definition,
        showOnDashboard: !!dto.showOnDashboard,
        dashboardColumnKeys: sanitizeDashboardColumns(
          dto.dashboardColumnKeys,
          definition,
        ),
        createdBy: actor.id,
        updatedBy: actor.id,
      }),
    );
    return successResponse(this.toReportDto(report), 'Report created');
  }

  async updateReport(actor: Actor, id: string, dto: UpsertSavedReportDto) {
    const report = await this.requireMutableReport(actor, id);
    if (dto.folderId) {
      await this.requireFolder(actor.orgId, dto.folderId);
      report.folderId = dto.folderId;
    }
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) {
        throw new BadRequestException('Report name is required');
      }
      report.name = name;
    }
    const catalog = await this.buildCatalog(actor);
    if (dto.definition) {
      report.definition = this.safeSanitize(dto.definition, catalog);
    }
    if (dto.showOnDashboard !== undefined) {
      report.showOnDashboard = dto.showOnDashboard;
    }
    if (dto.dashboardColumnKeys || dto.definition) {
      report.dashboardColumnKeys = sanitizeDashboardColumns(
        dto.dashboardColumnKeys ?? report.dashboardColumnKeys,
        report.definition,
      );
    }
    report.updatedBy = actor.id;
    const saved = await this.reportRepo.save(report);
    return successResponse(this.toReportDto(saved), 'Report updated');
  }

  async deleteReport(actor: Actor, id: string) {
    const report = await this.requireMutableReport(actor, id);
    await this.reportRepo.remove(report);
    return successResponse({ id }, 'Report deleted');
  }

  async shareReport(actor: Actor, id: string, dto: ShareSavedReportDto) {
    if (!isShareAdmin(actor.role)) {
      throw new ForbiddenException(
        'Only Admin and SuperAdmin can share reports',
      );
    }
    const report = await this.requireVisibleReport(actor, id);
    const userIds = [...new Set(dto.userIds ?? [])];
    const roleIds = [...new Set(dto.roleIds ?? [])];
    if (userIds.length) {
      const users = await this.userRepo.find({
        where: { id: In(userIds) },
      });
      if (users.length !== userIds.length) {
        throw new BadRequestException('One or more users were not found');
      }
    }
    if (roleIds.length) {
      const roles = await this.roleRepo.find({ where: { id: In(roleIds) } });
      if (roles.length !== roleIds.length) {
        throw new BadRequestException('One or more roles were not found');
      }
    }
    await this.shareRepo.delete({ reportId: report.id });
    const shares = [
      ...userIds.map((targetId) =>
        this.shareRepo.create({
          reportId: report.id,
          targetType: SavedReportShareTargetType.USER,
          targetId,
        }),
      ),
      ...roleIds.map((targetId) =>
        this.shareRepo.create({
          reportId: report.id,
          targetType: SavedReportShareTargetType.ROLE,
          targetId,
        }),
      ),
    ];
    if (shares.length) {
      await this.shareRepo.save(shares);
    }
    const refreshed = await this.requireVisibleReport(actor, report.id);
    return successResponse(
      this.toReportDto(refreshed),
      'Report sharing updated',
    );
  }

  async getCatalog(actor: Actor) {
    const catalog = await this.buildCatalog(actor);
    return successResponse({ sources: catalog }, 'Report catalog fetched');
  }

  async preview(actor: Actor, dto: PreviewReportDto) {
    const catalog = await this.buildCatalog(actor);
    const definition = this.safeSanitize(dto.definition, catalog);
    const result = await this.runDefinition(actor, definition, {
      page: dto.page ?? 1,
      limit: dto.limit ?? 10,
      all: dto.all,
    });
    return successResponse(result, 'Report preview fetched');
  }

  async exportReport(actor: Actor, id: string) {
    const report = await this.requireVisibleReport(actor, id);
    const catalog = await this.buildCatalog(actor);
    const definition = this.safeSanitize(report.definition, catalog);
    const result = await this.runDefinition(actor, definition, {
      page: 1,
      limit: 10000,
      all: true,
    });
    return successResponse(
      {
        name: report.name,
        ...result,
      },
      'Report export fetched',
    );
  }

  async dashboardSummaries(actor: Actor) {
    const reports = await this.reportRepo.find({
      where: { orgId: actor.orgId, showOnDashboard: true },
      relations: ['shares'],
      order: { updatedAt: 'DESC' },
    });
    const visible = reports.filter((report) =>
      canSeeSavedReport({
        role: actor.role,
        userId: actor.id,
        roleId: actor.roleId,
        createdBy: report.createdBy,
        shares: report.shares,
      }),
    );
    const catalog = await this.buildCatalog(actor);
    const summaries: Array<{
      id: string;
      name: string;
      folderId: string;
      columns: Array<{ key: string; label: string }>;
      rows: Record<string, string>[];
      total: number;
    }> = [];
    for (const report of visible) {
      try {
        const definition = this.safeSanitize(report.definition, catalog);
        const dashboardKeys = sanitizeDashboardColumns(
          report.dashboardColumnKeys,
          definition,
        );
        if (dashboardKeys.length === 0) continue;
        const previewDefinition: ReportDefinition = {
          ...definition,
          columns: definition.columns.filter((column) =>
            dashboardKeys.includes(column.key),
          ),
        };
        const result = await this.runDefinition(actor, previewDefinition, {
          page: 1,
          limit: 5,
        });
        summaries.push({
          id: report.id,
          name: report.name,
          folderId: report.folderId,
          columns: result.columns,
          rows: result.rows,
          total: result.total,
        });
      } catch {
        // Viewer lost access to this source/fields — skip the tile.
      }
    }
    return successResponse(summaries, 'Dashboard report summaries fetched');
  }

  private async runDefinition(
    actor: Actor,
    definition: ReportDefinition,
    paging: { page: number; limit: number; all?: boolean },
  ) {
    const scoped = await this.resolveScope(actor);
    const catalog = await this.buildCatalog(actor);
    const sourceKey = resolveSourceKey(definition);
    const source = catalog.find((item) => item.key === sourceKey);
    if (!source) {
      throw new ForbiddenException(
        'You do not have permission to report on this data source',
      );
    }
    const common = {
      orgId: actor.orgId,
      definition,
      scoped,
      page: paging.page,
      limit: paging.limit,
      all: paging.all,
    };
    if (sourceKey === 'SHIFTS') {
      return runShiftsReport({
        ...common,
        visitRepo: this.visitRepo,
        carePlanItemRepo: this.carePlanItemRepo,
        dynamicFields: source.fields,
      });
    }
    if (sourceKey === 'CLIENTS') {
      return runClientsReport({
        ...common,
        patientRepo: this.patientRepo,
        fields: source.fields,
      });
    }
    if (sourceKey === 'DSPS') {
      return runDspsReport({
        ...common,
        userRepo: this.userRepo,
        fields: source.fields,
      });
    }
    throw new BadRequestException('Unsupported report source');
  }

  private async buildCatalog(actor: Actor): Promise<ReportSourceDef[]> {
    const permissions = await this.loadPermissions(actor);
    const superAdmin = isSuperAdmin(actor.role);
    const carePlanFields = canViewModule(
      permissions,
      superAdmin,
      RbacModule.WORK,
    )
      ? await this.loadCarePlanFields(actor.orgId)
      : [];
    const sources = STATIC_REPORT_SOURCES.map((source) =>
      source.key === 'SHIFTS'
        ? { ...source, fields: [...source.fields, ...carePlanFields] }
        : source,
    );
    return filterCatalogForPermissions(sources, permissions, superAdmin);
  }

  private async loadCarePlanFields(orgId: string): Promise<ReportFieldDef[]> {
    const rows = await this.carePlanItemRepo
      .createQueryBuilder('item')
      .innerJoin(Visit, 'visit', 'visit.id = item.visitId')
      .select('item.sourceLabelKey', 'sourceLabelKey')
      .addSelect('MIN(item.label)', 'label')
      .where('visit.orgId = :orgId', { orgId })
      .groupBy('item.sourceLabelKey')
      .orderBy('MIN(item.label)', 'ASC')
      .getRawMany<{ sourceLabelKey: string; label: string }>();
    return rows.map((row) => ({
      key: carePlanFieldKey(row.sourceLabelKey),
      label: row.label || row.sourceLabelKey,
      type: 'string' as const,
      rbacModule: RbacModule.WORK,
      dynamic: true,
    }));
  }

  private async loadPermissions(actor: Actor): Promise<PermissionMap> {
    if (!actor.roleId) return {};
    const rows = await this.permissionRepo.find({
      where: { roleId: actor.roleId },
    });
    return Object.fromEntries(
      rows.map((row) => [
        row.module,
        {
          canView: row.canView,
          canCreate: row.canCreate,
          canEdit: row.canEdit,
          canDelete: row.canDelete,
        },
      ]),
    );
  }

  private async resolveScope(actor: Actor): Promise<{
    dspId?: string;
    clientIds?: string[] | null;
  }> {
    const slug = (actor.role ?? '').toUpperCase();
    if (slug === (Roles.DSP as string)) {
      return { dspId: actor.id };
    }
    if (slug === (Roles.CARE_COORDINATOR as string)) {
      const coordinator = await this.careCoordinatorRepo.findOne({
        where: { userId: actor.id, orgId: actor.orgId },
      });
      if (!coordinator) {
        return { clientIds: [] };
      }
      const links = await this.careCoordinatorPatientRepo.find({
        where: { careCoordinatorId: coordinator.id, deletedAt: IsNull() },
      });
      return { clientIds: links.map((link) => link.patientId) };
    }
    return { clientIds: null };
  }

  private safeSanitize(
    definition: ReportDefinition,
    catalog: ReportSourceDef[],
  ): ReportDefinition {
    try {
      return sanitizeDefinition(definition, catalog);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'REPORT_SOURCE_NOT_ALLOWED') {
        throw new ForbiddenException(
          'You do not have permission to report on this data source',
        );
      }
      if (code === 'REPORT_COLUMNS_REQUIRED') {
        throw new BadRequestException(
          'Select at least one column you are allowed to view',
        );
      }
      throw error;
    }
  }

  private async requireFolder(orgId: string, id: string) {
    const folder = await this.folderRepo.findOne({
      where: { id, orgId, isActive: true },
    });
    if (!folder) {
      throw new NotFoundException('Report folder not found');
    }
    return folder;
  }

  private async requireVisibleReport(actor: Actor, id: string) {
    const report = await this.reportRepo.findOne({
      where: { id, orgId: actor.orgId },
      relations: ['shares'],
    });
    if (
      !report ||
      !canSeeSavedReport({
        role: actor.role,
        userId: actor.id,
        roleId: actor.roleId,
        createdBy: report.createdBy,
        shares: report.shares,
      })
    ) {
      throw new NotFoundException('Saved report not found');
    }
    return report;
  }

  private async requireMutableReport(actor: Actor, id: string) {
    const report = await this.requireVisibleReport(actor, id);
    if (isShareAdmin(actor.role) || report.createdBy === actor.id) {
      return report;
    }
    throw new ForbiddenException('You cannot change this report');
  }

  private toReportDto(report: SavedReport) {
    return {
      id: report.id,
      folderId: report.folderId,
      name: report.name,
      definition: report.definition,
      showOnDashboard: report.showOnDashboard,
      dashboardColumnKeys: report.dashboardColumnKeys ?? [],
      createdBy: report.createdBy,
      updatedBy: report.updatedBy,
      createdAt: report.createdAt,
      updatedAt: report.updatedAt,
      shares: (report.shares ?? []).map((share) => ({
        id: share.id,
        targetType: share.targetType,
        targetId: share.targetId,
      })),
    };
  }
}
