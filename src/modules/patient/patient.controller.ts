import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Delete,
  UseGuards,
  Query,
  Put,
  HttpStatus,
  HttpException,
  BadRequestException,
  Res,
  UsePipes,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { listQueryValidationPipe } from '@common/pipes/list-query-validation.pipe';
import type { Response } from 'express';
import { PatientService } from './patient.service';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import {
  CreatePatientChecklistItemDto,
  ReplacePatientChecklistDto,
  UpdatePatientChecklistItemDto,
} from './dto/patient-checklist.dto';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { PatientListQueryDto } from './dto/patient-list-query.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { Roles, RbacModule } from '@common/constants';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { paginationOption } from '@common/utils/paginationOption';
import { UpdateClientReminderAssignmentsDto } from '@modules/reminders/dto/reminder.dto';
import { RemindersService } from '@modules/reminders/reminders.service';
import { FilesService } from '@modules/files/files.service';
import { PatientHoursService } from './patient-hours.service';
import { PatientMilesService } from './patient-miles.service';
import { ClientRelationsCallService } from './client-relations-call.service';
import {
  AdjustPatientHoursDto,
  UpsertPoolAllocationsDto,
} from './dto/patient-hours.dto';
import { AdjustPatientMilesDto } from './dto/patient-miles.dto';
import { CreateClientRelationsCallDto } from './dto/client-relations-call.dto';
import { SendShiftFormDto } from './dto/send-shift-form.dto';
import { ShiftFormDispatchService } from './shift-form-dispatch.service';
import { ClientAuditExportService } from './client-audit-export.service';
import {
  BulkClientAuditExportDto,
  ClientAuditExportDto,
} from './dto/client-audit-export.dto';
import {
  CLIENT_DOCUMENT_UPLOAD_MAX_BYTES,
  ClientDocumentPrefillService,
} from './client-document-prefill.service';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('patient')
export class PatientController {
  constructor(
    private readonly patientService: PatientService,
    private readonly remindersService: RemindersService,
    private readonly filesService: FilesService,
    private readonly patientHoursService: PatientHoursService,
    private readonly patientMilesService: PatientMilesService,
    private readonly clientRelationsCallService: ClientRelationsCallService,
    private readonly shiftFormDispatchService: ShiftFormDispatchService,
    private readonly clientAuditExportService: ClientAuditExportService,
    private readonly clientDocumentPrefillService: ClientDocumentPrefillService,
  ) {}

  @Post()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canCreate')
  create(
    @User() user: AuthTokenPayload,
    @Body() createPatientDto: CreatePatientDto,
  ) {
    return this.patientService.create(createPatientDto, user);
  }

  @Post('extract-from-document')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canCreate')
  @UseInterceptors(
    FileInterceptor('file', {
      // In memory only: the document is never written to disk or storage.
      storage: memoryStorage(),
      limits: { fileSize: CLIENT_DOCUMENT_UPLOAD_MAX_BYTES },
    }),
  )
  @ApiOperation({
    summary: 'Prefill a new client from a document (e.g. an ISP)',
    description:
      'Reads the uploaded PDF, DOCX, TXT, PNG or JPG with the configured AI provider (a local model by default) and returns client fields with found/confidence flags. Nothing is saved; the document is discarded after processing.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  extractFromDocument(
    @User() user: AuthTokenPayload,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.clientDocumentPrefillService.extractFromDocument(file, user);
  }

  @Get()
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  @UsePipes(listQueryValidationPipe)
  findByOrgId(
    @Query('columns[]') columns: string[],
    @Query() params: PatientListQueryDto,
    @User() user: AuthTokenPayload,
  ) {
    const { org_id, role } = user;
    const systemRoles = [
      Roles.DSP,
      Roles.CARE_COORDINATOR,
      Roles.ADMIN,
      Roles.SUPERADMIN,
    ];
    const isCustomRole = role && !systemRoles.includes(role as Roles);
    const typeRole = isCustomRole ? Roles.ADMIN : (role as Roles);
    const { optionsOnly, removeAssigned, dspId } = params;

    // Accept string or boolean — axios may send true, and ValidationPipe transform
    // can coerce query "true" → boolean depending on metatype.
    const wantsOptionsOnly =
      optionsOnly === 'true' || optionsOnly === (true as unknown as string);
    if (wantsOptionsOnly) {
      return this.patientService.findAllAsOptions(
        org_id,
        user,
        removeAssigned === 'true' ||
          removeAssigned === (true as unknown as string),
        dspId,
      );
    }

    switch (typeRole) {
      case Roles.DSP:
        return this.patientService.findByOrgId(
          org_id,
          params,
          columns,
          user,
          true,
        );
      case Roles.CARE_COORDINATOR:
      case Roles.ADMIN:
      case Roles.SUPERADMIN:
        return this.patientService.findByOrgId(
          org_id,
          paginationOption(params),
          columns,
          user,
          false,
        );
      default:
        throw new HttpException('Unauthorized access', HttpStatus.UNAUTHORIZED);
    }
  }

  @Get('check-phone')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  checkClientPhone(
    @User() user: AuthTokenPayload,
    @Query('phone') phone: string,
    @Query('excludePatientId') excludePatientId?: string,
  ) {
    if (!phone?.trim()) {
      throw new BadRequestException('Phone number is required');
    }
    return this.patientService.checkClientPhoneAvailable(
      phone,
      user,
      excludePatientId,
    );
  }

  @Get(':id')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  findOne(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.patientService.findOne(id, user);
  }

  @Get(':id/reminders')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  getReminderAssignments(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.remindersService.getClientAssignments(
      id,
      user.org_id as string,
    );
  }

  @Get(':id/required-file-gaps')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  getRequiredFileGaps(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.patientService.getRequiredFileGaps(id, user.org_id as string);
  }

  @Get(':id/risk-plans')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  listRiskPlans(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.patientService.listRiskPlans(id, user);
  }

  @Get(':id/risk-plans/:fileId/download')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  async downloadRiskPlan(
    @Param('id') id: string,
    @Param('fileId') fileId: string,
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const record = await this.patientService.findRiskPlanFileForDownload(
      id,
      fileId,
      user,
    );
    await this.filesService.streamFileToResponse(record, res);
  }

  @Get(':id/care-plan-documents')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  listCarePlanDocuments(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientService.listCarePlanDocuments(id, user);
  }

  @Get(':id/care-plan-documents/:fileId/download')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  async downloadCarePlanDocument(
    @Param('id') id: string,
    @Param('fileId') fileId: string,
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const record =
      await this.patientService.findCarePlanDocumentFileForDownload(
        id,
        fileId,
        user,
      );
    await this.filesService.streamFileToResponse(record, res);
  }

  @Get(':id/profile-image/download')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  async downloadProfileImage(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const record = await this.patientService.findProfileImageFileForDownload(
      id,
      user,
    );
    await this.filesService.streamFileToResponse(record, res);
  }

  @Put(':id/reminders')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  updateReminderAssignments(
    @Param('id') id: string,
    @Body() dto: UpdateClientReminderAssignmentsDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.remindersService.replaceClientAssignments(
      id,
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Get(':id/available-hours/history')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canView')
  getAvailableHoursHistory(
    @Param('id') id: string,
    @Query('page') page: string,
    @Query('limit') limit: string,
    @Query('month') month: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientHoursService.getHistory(
      id,
      user.org_id as string,
      Number(page) || 1,
      Number(limit) || 20,
      month,
    );
  }

  @Get(':id/available-hours/balance')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canView')
  getAvailableHoursBalance(
    @Param('id') id: string,
    @Query('month') month: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientHoursService.getBalanceSummary(
      id,
      user.org_id as string,
      month,
    );
  }

  @Get(':id/available-hours/pool-balances')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canView')
  async getPoolBalances(
    @Param('id') id: string,
    @Query('month') month: string,
    @User() user: AuthTokenPayload,
  ) {
    const data = await this.patientHoursService.getAllPoolBalances(
      id,
      user.org_id as string,
      month,
    );
    return { status: 'success', data, message: 'Pool balances fetched' };
  }

  @Put(':id/available-hours/pool-allocations')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canEdit')
  async upsertPoolAllocations(
    @Param('id') id: string,
    @Body() dto: UpsertPoolAllocationsDto,
    @User() user: AuthTokenPayload,
  ) {
    await this.patientHoursService.upsertPoolAllocations(
      id,
      user.org_id as string,
      dto.allocations,
    );
    return { status: 'success', message: 'Pool allocations updated' };
  }

  @Post(':id/available-hours/add')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canCreate')
  addAvailableHours(
    @Param('id') id: string,
    @Body() dto: AdjustPatientHoursDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientHoursService.addHours(
      id,
      user.org_id as string,
      dto.hours,
      user.id as string,
      dto.note,
      dto.month,
    );
  }

  @Post(':id/available-hours/remove')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canDelete')
  removeAvailableHours(
    @Param('id') id: string,
    @Body() dto: AdjustPatientHoursDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientHoursService.removeHours(
      id,
      user.org_id as string,
      dto.hours,
      user.id as string,
      dto.note,
      dto.month,
    );
  }

  @Post(':id/available-hours/reset')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canDelete')
  resetAvailableHours(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.patientHoursService.resetHours(
      id,
      user.org_id as string,
      user.id as string,
    );
  }

  @Get(':id/available-miles/history')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canView')
  getAvailableMilesHistory(
    @Param('id') id: string,
    @Query('page') page: string,
    @Query('limit') limit: string,
    @Query('month') month: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientMilesService.getHistory(
      id,
      user.org_id as string,
      Number(page) || 1,
      Number(limit) || 20,
      month,
    );
  }

  @Get(':id/available-miles/balance')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  getAvailableMilesBalance(
    @Param('id') id: string,
    @Query('month') month: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientMilesService.getBalanceSummary(
      id,
      user.org_id as string,
      month,
    );
  }

  @Post(':id/available-miles/add')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canCreate')
  addAvailableMiles(
    @Param('id') id: string,
    @Body() dto: AdjustPatientMilesDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientMilesService.addMiles(
      id,
      user.org_id as string,
      dto.miles,
      user.id as string,
      dto.note,
      dto.month,
    );
  }

  @Post(':id/available-miles/remove')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canDelete')
  removeAvailableMiles(
    @Param('id') id: string,
    @Body() dto: AdjustPatientMilesDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientMilesService.removeMiles(
      id,
      user.org_id as string,
      dto.miles,
      user.id as string,
      dto.note,
      dto.month,
    );
  }

  @Post(':id/available-miles/reset')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canDelete')
  resetAvailableMiles(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.patientMilesService.resetMiles(
      id,
      user.org_id as string,
      user.id as string,
    );
  }

  @Post('audit-export/bulk')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  async exportBulkClientAudit(
    @Body() dto: BulkClientAuditExportDto,
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const result = await this.clientAuditExportService.exportBulkAuditPackage(
      user.org_id as string,
      dto,
      user,
    );
    res.setHeader('Content-Type', result.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
    );
    res.send(result.buffer);
  }

  @Post(':id/audit-export')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  async exportClientAudit(
    @Param('id') id: string,
    @Body() dto: ClientAuditExportDto,
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const result = await this.clientAuditExportService.exportAuditPackage(
      id,
      user.org_id as string,
      dto,
      user,
    );
    res.setHeader('Content-Type', result.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
    );
    res.send(result.buffer);
  }

  @Get(':id/relations-calls')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  getClientRelationsCalls(
    @Param('id') id: string,
    @Query('page') page: string,
    @Query('limit') limit: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.clientRelationsCallService.getHistory(
      id,
      user.org_id as string,
      Number(page) || 1,
      Number(limit) || 20,
    );
  }

  @Get(':id/checklist-change-history')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  getChecklistChangeHistory(
    @Param('id') id: string,
    @Query('page') page: string,
    @Query('limit') limit: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientService.getChecklistChangeHistory(
      id,
      user.org_id as string,
      Number(page) || 1,
      Number(limit) || 20,
    );
  }

  @Post(':id/shift-form/send')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canCreate')
  sendShiftForm(
    @Param('id') id: string,
    @Body() dto: SendShiftFormDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.shiftFormDispatchService.sendShiftFormToDsps(
      id,
      user.org_id as string,
      dto,
      user.id as string,
    );
  }

  @Post(':id/relations-calls')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canCreate')
  createClientRelationsCall(
    @Param('id') id: string,
    @Body() dto: CreateClientRelationsCallDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.clientRelationsCallService.createCall(
      id,
      user.org_id as string,
      dto,
      user.id as string,
    );
  }

  @Get(':id/checklist-items')
  @ApiOperation({
    summary:
      'Client Checklist tab: list Care Supports Checklist items (frequency, category, flags, help texts)',
  })
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  getChecklistItems(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.patientService.getChecklistItems(id, user);
  }

  @Put(':id/checklist-items')
  @ApiOperation({
    summary:
      'Client Checklist tab: replace all checklist items without touching other client fields',
  })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  replaceChecklistItems(
    @Param('id') id: string,
    @Body() dto: ReplacePatientChecklistDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientService.replaceChecklistItems(id, dto, user);
  }

  @Post(':id/checklist-items')
  @ApiOperation({ summary: 'Client Checklist tab: add one checklist item' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  addChecklistItem(
    @Param('id') id: string,
    @Body() dto: CreatePatientChecklistItemDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientService.addChecklistItem(id, dto, user);
  }

  @Put(':id/checklist-items/:itemId')
  @ApiOperation({ summary: 'Client Checklist tab: update one checklist item' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  updateChecklistItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdatePatientChecklistItemDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.patientService.updateChecklistItem(id, itemId, dto, user);
  }

  @Delete(':id/checklist-items/:itemId')
  @ApiOperation({ summary: 'Client Checklist tab: remove one checklist item' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  removeChecklistItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @User() user: AuthTokenPayload,
    @Query('changeReason') changeReason?: string,
  ) {
    return this.patientService.removeChecklistItem(
      id,
      itemId,
      user,
      typeof changeReason === 'string' ? changeReason : undefined,
    );
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() updatePatientDto: UpdatePatientDto,
    @User() user: AuthTokenPayload,
  ) {
    if (!user.org_id) {
      throw new BadRequestException('Organization not found');
    }
    return this.patientService.update(
      id,
      updatePatientDto,
      user.id,
      user.org_id,
    );
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canDelete')
  @Delete(':id')
  remove(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.patientService.remove(id, user.id);
  }
}
