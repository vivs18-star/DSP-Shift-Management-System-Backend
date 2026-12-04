import { createVisitPhotoMulterOptions } from '@shared/file-upload';
import { MediaUploadService } from '@shared/storage';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { VisitService } from './visit.service';
import { ShiftHandoffService } from '@modules/shift-handoff/shift-handoff.service';
import { PreviousSessionReviewService } from './previous-session-review.service';
import { CareSessionService } from './care-session.service';
import { OfflineBreakService } from './offline-break.service';
import { RecordBreakEventDto } from './dto/record-break-event.dto';
import { ConfirmationResponse } from './entities/two-to-one-confirmation.entity';
import { UpdateVisitDto } from './dto/update-visit.dto';
import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Delete,
  Req,
  HttpException,
  UseGuards,
  UploadedFiles,
  HttpStatus,
  Query,
  Put,
  Res,
  UsePipes,
} from '@nestjs/common';
import type { Response } from 'express';
import { listQueryValidationPipe } from '@common/pipes/list-query-validation.pipe';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import { MarkClockOutReminderSentDto } from './dto/mark-clock-out-reminder-sent.dto';
import { CheckSafeZoneLocationDto } from './dto/check-safe-zone-location.dto';
import { CreateVisitDto } from './dto/create-visit.dto';
import { ApproveVisitDto } from './dto/approve-visit.dto';
import { ApproveMileageDto } from './dto/approve-mileage.dto';
import { RejectVisitDto } from './dto/reject-visit.dto';
import { RejectMileageDto } from './dto/reject-mileage.dto';
import { BlurBlankDetectDto } from './dto/blur-blank-detect.dto';
import { RephraseTextDto } from './dto/rephrase-text.dto';
import { AiValidateSubmitDto } from './dto/ai-validate-submit.dto';
import { AiNoteReviewDto } from './dto/ai-note-review.dto';
import { AiNoteReviewService } from './ai-note-review.service';
import type { AuthRequest } from '@common/interface/request.interface';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { paginationOption } from '@common/utils/paginationOption';
import type {
  AuthTokenPayload,
  CommonPaginationOptionType,
} from '@common/types';
import { VisitListQueryDto } from './dto/visit-list-query.dto';
import { AppLogger } from '@common/logger/app.logger';
import { UseInterceptors } from '@nestjs/common';
import {
  AnyFilesInterceptor,
  FilesInterceptor,
} from '@nestjs/platform-express';

import { parseBulkFormData } from '@helper/bulkInsertHelper';
import { successResponse } from '@common/utils';
import { User } from '@common/decorators';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { parseSyncTimestamp } from './sync-timestamp.util';

const normalizeVisitFilePath = (path: string): string => {
  const trimmed = path.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http')) {
    try {
      return new URL(trimmed).pathname;
    } catch {
      return trimmed;
    }
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
};

const visitFilePathsMatch = (a: string, b: string): boolean =>
  normalizeVisitFilePath(a) === normalizeVisitFilePath(b);

const isTruthyFlag = (value: unknown): boolean =>
  value === true || value === 'true' || value === '1';

const VISIT_WORK_ROLES = [
  Roles.DSP,
  Roles.CARE_COORDINATOR,
  Roles.ADMIN,
  Roles.SUPERADMIN,
] as const;

const BILLING_ADMIN_ROLES = [Roles.ADMIN, Roles.SUPERADMIN] as const;

@ApiTags('Visits')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('visit')
export class VisitController {
  constructor(
    private readonly visitService: VisitService,
    private readonly shiftHandoffService: ShiftHandoffService,
    private readonly previousSessionReviewService: PreviousSessionReviewService,
    private readonly careSessionService: CareSessionService,
    private readonly offlineBreakService: OfflineBreakService,
    private readonly aiNoteReviewService: AiNoteReviewService,
    private readonly mediaUpload: MediaUploadService,
    private readonly logger: AppLogger,
  ) {}

  //===================creation area===================
  @ApiOperation({ summary: 'Create a new shift/visit log' })
  @Post()
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @UseInterceptors(
    FilesInterceptor('image', undefined, createVisitPhotoMulterOptions()),
  )
  async createVisit(
    @Body() body: CreateVisitDto,
    @Req() req: AuthRequest,
    @UploadedFiles() files: Array<Express.Multer.File>,
  ) {
    const orgId = req.user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    if (!body.clientId) {
      throw new BadRequestException('clientId is required');
    }

    const filePaths = files?.length
      ? await this.mediaUpload.uploadVisitPhotos({
          orgId,
          scopeId: body.clientId,
          files,
        })
      : [];

    const imageObjects = files?.length
      ? files.map((file, index) => ({
          fileName: file.originalname,
          originalName: file.originalname,
          serverPath: filePaths[index] ?? '',
        }))
      : [];

    return await this.visitService.createVisit(
      {
        ...body,
        ...req.user,
        filePaths,
      },
      imageObjects,
    );
  }

  @ApiOperation({ summary: 'Bulk upsert visits for offline sync' })
  @Post('bulk-upsert')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @UseInterceptors(AnyFilesInterceptor(createVisitPhotoMulterOptions()))
  async bulkUpsertVisit(
    @Req() req: AuthRequest,
    @UploadedFiles() files: Array<Express.Multer.File>,
  ) {
    const orgId = req.user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    const body = req.body;
    const combinedData = parseBulkFormData<CreateVisitDto | UpdateVisitDto>(
      body,
      [],
    );

    const fileMap: Record<number, { keys: string[] }> = {};

    if (files?.length) {
      for (const file of files) {
        const match = file.fieldname.match(/(\d+)\[/);
        if (!match) continue;
        const index = Number(match[1]);
        const row = combinedData[index] as { id?: string; clientId?: string };
        const scopeId = row?.id ?? row?.clientId;
        if (!scopeId) continue;

        const [key] = await this.mediaUpload.uploadVisitPhotos({
          orgId,
          scopeId,
          files: [file],
        });
        if (!fileMap[index]) {
          fileMap[index] = { keys: [] };
        }
        fileMap[index].keys.push(key);
      }
    }

    combinedData.forEach((data, index) => {
      if (fileMap[index]) {
        const existingPaths =
          [data?.filePaths].flat().filter((path) => path !== undefined) || [];
        data.filePaths = [...existingPaths, ...fileMap[index].keys];
      }
    });

    return await this.visitService.upsertManyVisits(combinedData, req.user);
  }

  @ApiOperation({
    summary:
      'Get the currently active (RUNNING) visit for the authenticated DSP',
  })
  @Get('me/active')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  async getMyActiveVisit(@User() user: AuthTokenPayload) {
    const visit = await this.visitService.getMyActiveVisit(user);
    return successResponse(
      visit,
      visit ? 'Active visit found' : 'No active visit',
    );
  }

  @ApiOperation({ summary: 'Get all visits based on role access levels' })
  @Get()
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @UsePipes(listQueryValidationPipe)
  async getAllVisit(
    @Req() req: AuthRequest,
    @Query('columns[]') columns: string[],
    @Query('dspId[]') dspIds: string[],
    @Query('clientId[]') clientIds: string[],
    @Query('status[]') statuses: string[],
    @Query('classification[]') classifications: string[],
    @Query() params: VisitListQueryDto,
  ) {
    const { id, role, org_id } = req.user;
    const systemRoles = [
      Roles.DSP,
      Roles.CARE_COORDINATOR,
      Roles.ADMIN,
      Roles.SUPERADMIN,
    ];
    const isCustomRole = role && !systemRoles.includes(role as Roles);
    const typeRole = isCustomRole ? Roles.ADMIN : (role as Roles);

    if (!typeRole || !id) {
      throw new HttpException('Unauthorized access', HttpStatus.UNAUTHORIZED);
    }
    if (!org_id) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    switch (typeRole) {
      case Roles.DSP:
        return await this.visitService.getAllVisits(id, columns, {
          page: params.page,
          limit: params.limit,
          startDate: params.startDate,
          endDate: params.endDate,
        });
      case Roles.CARE_COORDINATOR:
      case Roles.ADMIN:
      case Roles.SUPERADMIN: {
        const { dspId, clientId, ...listParams } = params;
        return await this.visitService.getAllVisitsByOrganization(
          org_id,
          paginationOption(listParams),
          dspIds?.length ? dspIds : dspId,
          clientIds?.length ? clientIds : clientId,
          columns,
          statuses,
          classifications,
        );
      }
      default:
        throw new HttpException('Unauthorized access', HttpStatus.UNAUTHORIZED);
    }
  }

  @ApiOperation({
    summary: 'Get visit statistics (total shifts, hours, unique DSPs/clients)',
  })
  @Get('statistics')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  async getVisitStatistics(
    @Req() req: AuthRequest,
    @Query('dspId[]') dspIds: string[],
    @Query('clientId[]') clientIds: string[],
    @Query() params: CommonPaginationOptionType,
  ) {
    const { role, org_id } = req.user;
    const systemRoles = [
      Roles.DSP,
      Roles.CARE_COORDINATOR,
      Roles.ADMIN,
      Roles.SUPERADMIN,
    ];
    const isCustomRole = role && !systemRoles.includes(role as Roles);
    const typeRole = isCustomRole ? Roles.ADMIN : (role as Roles);

    if (!org_id) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }

    if (typeRole === Roles.DSP) {
      throw new HttpException('Unauthorized access', HttpStatus.UNAUTHORIZED);
    }

    return await this.visitService.getVisitStatistics(
      org_id,
      paginationOption(params),
      dspIds,
      clientIds,
    );
  }

  //===================Read area===================

  @ApiOperation({
    summary: 'Get visits modified after a timestamp (for offline sync)',
  })
  @Get('updated/:after')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  async findUpdatedVisit(
    @Req() req: AuthRequest,
    @Param('after') after: string,
  ) {
    const { id } = req.user;
    const utcTimestamp = parseSyncTimestamp(after);
    // Capture before querying so the client watermark cannot advance past
    // edits that commit while this request is in flight.
    const capturedAt = new Date().toISOString();
    // MED-BUG-13: the delta is paged; when it is cut, syncedAt is the last
    // change returned so the next sync picks up where this one stopped.
    const { visits: modifiedVisits, hasMore } =
      await this.visitService.getModifiedVisitsPage(id, utcTimestamp);
    const deletedVisits = await this.visitService.getDeletedVisits(
      id,
      utcTimestamp,
    );
    const syncedAt = this.visitService.resolveModifiedVisitsSyncedAt(
      capturedAt,
      modifiedVisits,
      hasMore,
    );

    if (!modifiedVisits && !deletedVisits) {
      throw new HttpException('Visit not found', HttpStatus.NOT_FOUND);
    }
    return successResponse(
      { modifiedVisits, deletedVisits, syncedAt, hasMore },
      'Visit fetch successfully',
    );
  }

  @ApiOperation({ summary: 'Get visit statistics for the current user' })
  @Get('visit-statistics')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  async dashboardStatistics(
    @User() user: AuthTokenPayload,
    @Query() query: { timeZone: string },
  ) {
    const { id } = user;

    if (!id) {
      throw new HttpException('Unauthorized access', HttpStatus.UNAUTHORIZED);
    }

    return await this.visitService.getUserVisitStatistics(id, query.timeZone);
  }

  @Get('org-statistics')
  @RolesDecorator(Roles.CARE_COORDINATOR, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canView')
  async orgDashboardStatistics(
    @User() user: AuthTokenPayload,
    @Query() query: { timeZone: string },
  ) {
    const { org_id } = user;

    if (!org_id) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }

    return await this.visitService.getOrgVisitStatistics(
      org_id,
      query.timeZone,
    );
  }

  @Get('history/:id')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getVisitHistory(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Query('columns[]') columns?: string[],
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return await this.visitService.getClientVisitHistory(id, user, columns, {
      page,
      limit,
    });
  }

  @ApiOperation({ summary: 'Get clock-in queue for a client' })
  @Get('queue/:clientId')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canView')
  async getQueueForClient(
    @Param('clientId') clientId: string,
    @Req() req: AuthRequest,
  ) {
    const { org_id } = req.user;
    if (!org_id) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    return this.visitService.getQueueForClient(clientId, org_id);
  }

  @ApiOperation({ summary: 'Get pending clock-in hours report' })
  @Get('pending-hours-report')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canView')
  async getPendingHoursReport(
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Req() req: AuthRequest,
  ) {
    const { org_id } = req.user;
    if (!org_id) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    return this.visitService.getPendingHoursReport(org_id, startDate, endDate);
  }

  @ApiOperation({ summary: 'Approve a completed visit for billing' })
  @Post(':id/approve')
  @RolesDecorator(...BILLING_ADMIN_ROLES)
  @RequirePermission(RbacModule.BILLING, 'canEdit')
  async approveVisit(
    @Param('id') id: string,
    @Body() body: ApproveVisitDto,
    @Req() req: AuthRequest,
  ) {
    const { id: actorUserId, org_id: orgId } = req.user;
    if (!orgId) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    return this.visitService.approveVisit(
      id,
      orgId,
      body.classification,
      actorUserId,
    );
  }

  @ApiOperation({ summary: 'Reject a completed visit for billing' })
  @Post(':id/reject')
  @RolesDecorator(...BILLING_ADMIN_ROLES)
  @RequirePermission(RbacModule.BILLING, 'canEdit')
  async rejectVisit(
    @Param('id') id: string,
    @Body() body: RejectVisitDto,
    @Req() req: AuthRequest,
  ) {
    const { id: actorUserId, org_id: orgId } = req.user;
    if (!orgId) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    return this.visitService.rejectVisit(id, orgId, body.reason, actorUserId);
  }

  @ApiOperation({
    summary: 'Reopen an approved visit so it can be edited again (admin only)',
  })
  @Post(':id/reopen')
  @RolesDecorator(...BILLING_ADMIN_ROLES)
  @RequirePermission(RbacModule.BILLING, 'canEdit')
  async reopenVisit(@Param('id') id: string, @Req() req: AuthRequest) {
    const { id: actorUserId, org_id: orgId } = req.user;
    if (!orgId) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    return this.visitService.reopenApprovedVisit(id, orgId, actorUserId);
  }

  @ApiOperation({ summary: 'Approve a mileage claim on a completed visit' })
  @Post(':id/mileage/approve')
  @RolesDecorator(...BILLING_ADMIN_ROLES)
  @RequirePermission(RbacModule.BILLING, 'canEdit')
  async approveMileageClaim(
    @Param('id') id: string,
    @Body() body: ApproveMileageDto,
    @Req() req: AuthRequest,
  ) {
    const { id: actorUserId, org_id: orgId } = req.user;
    if (!orgId) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    return this.visitService.approveMileageClaim(
      id,
      orgId,
      body.classification,
      actorUserId,
    );
  }

  @ApiOperation({ summary: 'Reject a mileage claim on a completed visit' })
  @Post(':id/mileage/reject')
  @RolesDecorator(...BILLING_ADMIN_ROLES)
  @RequirePermission(RbacModule.ACTION_CENTER, 'canEdit')
  async rejectMileageClaim(
    @Param('id') id: string,
    @Body() body: RejectMileageDto,
    @Req() req: AuthRequest,
  ) {
    const { id: actorUserId, org_id: orgId } = req.user;
    if (!orgId) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    return this.visitService.rejectMileageClaim(
      id,
      orgId,
      body.rejectionReason,
      actorUserId,
    );
  }

  @ApiOperation({ summary: 'Get ready-to-bill approved timesheets' })
  @Get('billing-report')
  @RolesDecorator(...BILLING_ADMIN_ROLES)
  @RequirePermission(RbacModule.BILLING, 'canView')
  async getBillingReport(
    @Req() req: AuthRequest,
    @Query('dspId[]') dspIds: string[],
    @Query('clientId[]') clientIds: string[],
    @Query() params: CommonPaginationOptionType,
  ) {
    const { org_id: orgId } = req.user;
    if (!orgId) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    return this.visitService.getBillingReport(
      orgId,
      paginationOption(params),
      dspIds,
      clientIds,
    );
  }

  @ApiOperation({
    summary: 'Export approved ready-to-bill timesheets',
    description:
      'Every selected timesheet is checked with the shared billing readiness rule (approved, clock in/out, geo in, geo out, notes of at least 60 characters, no pending mileage or clock-out change review). ' +
      'Without excludeFlagged, any flagged timesheet makes the request fail with 422 and a list of flagged timesheets and reasons. ' +
      'With excludeFlagged=true, only the valid timesheets are exported and recorded as billed; the excluded count is returned in the body and the X-Billing-Excluded-Count header.',
  })
  @ApiQuery({
    name: 'excludeFlagged',
    required: false,
    type: Boolean,
    description:
      'Export only valid timesheets and skip flagged ones ("Export/Bill all except flagged"). May also be sent in the body.',
  })
  @ApiResponse({
    status: 422,
    description:
      'One or more selected timesheets are not ready to bill: { message, code: "BILLING_NOT_READY", flagged: [{ visitId, dspName, clientName, date, reasons: [{ code, message }] }], validCount, flaggedCount }',
  })
  @Post('billing-export')
  @RolesDecorator(...BILLING_ADMIN_ROLES)
  @RequirePermission(RbacModule.BILLING, 'canCreate')
  async exportBillingReport(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
    @Body()
    payload: {
      visitIds: string[];
      filters?: Record<string, unknown>;
      excludeFlagged?: boolean | string;
    },
    @Query('excludeFlagged') excludeFlaggedQuery?: string,
  ) {
    const { org_id: orgId, id: actorUserId } = req.user;
    if (!orgId) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }
    const excludeFlagged =
      isTruthyFlag(excludeFlaggedQuery) ||
      isTruthyFlag(payload?.excludeFlagged);
    const result = await this.visitService.exportBillingTimesheets(
      orgId,
      actorUserId,
      payload?.visitIds ?? [],
      payload?.filters,
      { excludeFlagged },
    );
    const excludedCount =
      (result as { data?: { excludedCount?: number } })?.data?.excludedCount ??
      0;
    res.setHeader('X-Billing-Excluded-Count', String(excludedCount));
    return result;
  }

  @Get(':id/previous-session-review')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({
    summary:
      'Get previous session notes review for the client true prior shift',
  })
  async getPreviousSessionReview(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    const review =
      await this.previousSessionReviewService.getPreviousSessionReview(
        id,
        user,
      );
    return successResponse(
      review,
      review ? 'Previous session review loaded.' : 'No previous session found.',
    );
  }

  @Get(':id/handoff')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({
    summary: 'Get shift handoff recap for incoming DSP (2-to-1 care)',
  })
  async getHandoff(@Param('id') id: string, @User() user: AuthTokenPayload) {
    const recap = await this.shiftHandoffService.getHandoff(id, user);
    return successResponse(recap, 'Handoff recap loaded.');
  }

  @Post(':id/handoff/acknowledge')
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @ApiOperation({ summary: 'Acknowledge shift handoff recap' })
  async acknowledgeHandoff(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    const result = await this.shiftHandoffService.acknowledgeHandoff(id, user);
    return successResponse(result, 'Handoff acknowledged.');
  }

  @Post(':id/breaks')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @ApiOperation({
    summary: 'Record a break start or break end on a running shift',
    description:
      'Offline-tolerant: send a device-generated `clientRequestId` and the `clientCapturedAt` time the DSP tapped the button. Re-sending the same `clientRequestId` returns the original receipt with `deduplicated: true`. A break end with no open break is rejected (400) so the device can keep it queued behind its start.',
  })
  async recordBreakEvent(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() body: RecordBreakEventDto,
  ) {
    const receipt = await this.offlineBreakService.recordBreakEvent(
      id,
      body,
      user,
    );
    return successResponse(
      receipt,
      receipt.deduplicated ? 'Break already recorded.' : 'Break recorded.',
    );
  }

  @Post(':id/leave-queue')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @ApiOperation({
    summary:
      'Leave the clock-in queue: cancel a PENDING_CLOCKIN shift without creating a time record',
  })
  async leaveQueue(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.visitService.leaveQueue(id, user);
  }

  @Post(':id/clock-out-reminder-sent')
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @ApiOperation({
    summary: 'Mark clock-out reminder as sent for a running shift (dedup)',
  })
  async markClockOutReminderSent(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() body: MarkClockOutReminderSentDto,
  ) {
    const result = await this.visitService.markClockOutReminderSent(
      id,
      user.id!,
      body.reason ?? 'hours',
    );
    return successResponse(result, 'Clock-out reminder marked as sent.');
  }

  @Get(':id/family-freeform-notes')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({ summary: 'List all family freeform notes for a shift' })
  async getFamilyFreeformNotes(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedPage = page ? Number.parseInt(page, 10) : 1;
    const parsedLimit = limit ? Number.parseInt(limit, 10) : 10;
    return this.visitService.getFamilyFreeformNotesForVisit(
      id,
      user,
      Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
      Number.isFinite(parsedLimit) ? parsedLimit : 10,
    );
  }

  @Post(':id/geofence-check')
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @ApiOperation({
    summary:
      'Re-check a running shift GPS point against the client safe-zone net',
  })
  async checkSafeZoneLocation(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() body: CheckSafeZoneLocationDto,
  ) {
    const result = await this.visitService.checkSafeZoneLocation(
      id,
      user.id!,
      body.latitude,
      body.longitude,
    );
    return successResponse(result, 'Safe zone location checked.');
  }

  @Get(':id')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canView')
  async getVisitById(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return await this.visitService.getVisitById(id, user);
  }

  //===================Update area===================

  @Post(':id/reconcile-available-hours')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENT_HOURS, 'canEdit')
  @ApiOperation({
    summary:
      'Re-apply available hours deduction for a completed shift (billable hours)',
  })
  async reconcileAvailableHours(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    await this.visitService.reconcileAvailableHoursDeduction(id, user.id);
    return successResponse({ id }, 'Available hours deduction reconciled');
  }

  @ApiOperation({ summary: 'Detect blurry or blank shift photos' })
  @Post('image/blur-blank-detect')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canEdit')
  async blurBlankDetect(
    @Body() body: BlurBlankDetectDto,
    @User() user: AuthTokenPayload,
  ) {
    const result = await this.visitService.blurBlankDetect(
      body.image_base64,
      user,
    );
    return successResponse(result, 'Image blur detection completed');
  }

  @ApiOperation({
    summary: 'Rephrase prior shift notes for autofill on a new shift',
  })
  @Post('text/rephrase')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canEdit')
  async rephraseText(
    @Body() body: RephraseTextDto,
    @User() user: AuthTokenPayload,
  ) {
    const result = await this.visitService.rephraseText(body.text, user);
    return successResponse(result, 'Text rephrased.');
  }

  @ApiOperation({
    summary:
      'AI grammar & clarity review of a DSP shift note. Returns an optional rewrite suggestion; never modifies or saves the note.',
  })
  @Post(':id/ai-note-review')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canEdit')
  async reviewNote(
    @Param('id') id: string,
    @Body() body: AiNoteReviewDto,
    @User() user: AuthTokenPayload,
  ) {
    const result = await this.aiNoteReviewService.reviewNote(
      id,
      body.notes,
      user,
    );
    return successResponse(
      result,
      result.hasSuggestion
        ? 'Grammar & clarity suggestion generated.'
        : 'No grammar or clarity improvements were suggested.',
    );
  }

  @ApiOperation({
    summary: 'Validate shift documentation with AI before submit',
  })
  @Post(':id/ai-validate-submit')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canEdit')
  async validateAiSubmit(
    @Param('id') id: string,
    @Body() body: AiValidateSubmitDto,
    @User() user: AuthTokenPayload,
  ) {
    const result = await this.visitService.validateAiSubmit(id, user, body);
    return successResponse(result, 'AI validation completed');
  }

  @Put(':id')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @UseInterceptors(
    FilesInterceptor('image', undefined, createVisitPhotoMulterOptions()),
  )
  async update(
    @Param('id') id: string,
    @Body() updateVisitDto: UpdateVisitDto,
    @Req() req: AuthRequest,
    @UploadedFiles() files: Array<Express.Multer.File>,
  ) {
    const orgId = req.user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    const newFilePaths = files?.length
      ? await this.mediaUpload.uploadVisitPhotos({
          orgId,
          scopeId: id,
          files,
        })
      : [];

    const rawToDelete = updateVisitDto.filePathsToDelete;
    const pathsToDelete = (
      Array.isArray(rawToDelete)
        ? rawToDelete
        : rawToDelete
          ? [rawToDelete]
          : []
    )
      .filter((p): p is string => typeof p === 'string' && p.trim() !== '')
      .map(normalizeVisitFilePath)
      .filter(Boolean);
    delete updateVisitDto.filePathsToDelete;

    // MED-BUG-07: removed photos are deleted only after the update commits;
    // if the update throws, the photos uploaded for it are removed instead.
    const rawOldFilePaths = updateVisitDto.filePaths;
    if (rawOldFilePaths !== undefined) {
      const clientKeepPaths = (
        Array.isArray(rawOldFilePaths) ? rawOldFilePaths : [rawOldFilePaths]
      )
        .filter(
          (path): path is string =>
            typeof path === 'string' && path.trim() !== '',
        )
        .map(normalizeVisitFilePath)
        .filter(
          (path) =>
            path &&
            !pathsToDelete.some((deleted) =>
              visitFilePathsMatch(deleted, path),
            ),
        );
      updateVisitDto.filePaths = [...clientKeepPaths, ...newFilePaths];
    } else if (newFilePaths.length > 0) {
      updateVisitDto.filePaths = newFilePaths;
    } else {
      delete updateVisitDto.filePaths;
    }

    const imageObjects = files?.length
      ? files.map((file, index) => ({
          fileName: file.originalname,
          originalName: file.originalname,
          serverPath: newFilePaths[index] ?? '',
        }))
      : [];

    try {
      await this.visitService.update(id, updateVisitDto, req.user);
    } catch (error) {
      await Promise.all(
        newFilePaths.map((stored) =>
          this.mediaUpload.deleteStoredPath(stored).catch(() => undefined),
        ),
      );
      throw error;
    }

    for (const relPath of pathsToDelete) {
      await this.mediaUpload
        .deleteStoredPath(relPath)
        .catch((err) =>
          this.logger.error(
            `Failed to delete removed visit photo after update of ${id}`,
            err,
          ),
        );
    }

    return successResponse(
      {
        id,
        filePaths: updateVisitDto.filePaths ?? [],
        imageObjects,
      },
      'Shift updated successfully',
    );
  }

  //===================Care Session / 2-to-1 Confirmations===================

  @ApiOperation({
    summary: 'Get any pending 2-to-1 confirmation for the current DSP',
  })
  @Get('care-session/my-confirmation')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canView')
  async getMyPendingConfirmation(@User() user: AuthTokenPayload) {
    const confirmation = await this.careSessionService.getMyPendingConfirmation(
      user.id!,
    );
    return successResponse(confirmation, 'Confirmation fetched');
  }

  @ApiOperation({
    summary: 'Get peer visit IDs for a given visit (2-to-1 peer documentation)',
  })
  @Get('care-session/peer-visits/:visitId')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canView')
  async getPeerVisits(@Param('visitId') visitId: string) {
    const peerVisitIds = await this.careSessionService.getPeerVisitIds(visitId);
    return successResponse(peerVisitIds, 'Peer visits fetched');
  }

  @ApiOperation({ summary: 'Get care session for a specific visit' })
  @Get('care-session/for-visit/:visitId')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canView')
  async getSessionForVisit(@Param('visitId') visitId: string) {
    const session = await this.careSessionService.getSessionForVisit(visitId);
    return successResponse(session, 'Session fetched');
  }

  @ApiOperation({ summary: 'Respond to a 2-to-1 confirmation' })
  @Post('care-session/confirmation/:confirmationId/respond')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  async respondToConfirmation(
    @Param('confirmationId') confirmationId: string,
    @Body() body: { response: 'CONFIRMED' | 'DENIED' },
    @User() user: AuthTokenPayload,
  ) {
    const responseEnum =
      body.response === 'CONFIRMED'
        ? ConfirmationResponse.CONFIRMED
        : ConfirmationResponse.DENIED;
    const confirmation = await this.careSessionService.respondToConfirmation(
      confirmationId,
      user.id!,
      responseEnum,
    );
    return successResponse(confirmation, 'Confirmation response recorded');
  }

  @ApiOperation({
    summary: 'Get care session detail with intervals and confirmations',
  })
  @Get('care-session/:sessionId')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canView')
  async getCareSession(@Param('sessionId') sessionId: string) {
    const session = await this.careSessionService.getSessionDetail(sessionId);
    return successResponse(session, 'Care session fetched');
  }

  @ApiOperation({
    summary: 'Get pending 2-to-1 confirmation for current DSP in a session',
  })
  @Get('care-session/:sessionId/confirmation')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canView')
  async getPendingConfirmation(
    @Param('sessionId') sessionId: string,
    @User() user: AuthTokenPayload,
  ) {
    const confirmation = await this.careSessionService.getPendingConfirmation(
      user.id!,
      sessionId,
    );
    return successResponse(confirmation, 'Confirmation fetched');
  }

  @ApiOperation({
    summary: 'Get all confirmations for a care session (admin view)',
  })
  @Get('care-session/:sessionId/confirmations')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR)
  async getSessionConfirmations(@Param('sessionId') sessionId: string) {
    const confirmations =
      await this.careSessionService.getSessionConfirmations(sessionId);
    return successResponse(confirmations, 'Confirmations fetched');
  }

  @ApiOperation({
    summary: 'Toggle external 2:1 care on/off for a running visit',
  })
  @Patch(':id/external-two-to-one')
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  async toggleExternalTwoToOne(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() body: { on: boolean },
  ) {
    const result = await this.careSessionService.toggleExternalTwoToOne(
      id,
      user.id!,
      body.on,
    );
    return successResponse(
      result,
      body.on ? 'External 2:1 enabled' : 'External 2:1 disabled',
    );
  }

  @ApiOperation({ summary: 'Check if external 2:1 is active for a visit' })
  @Get(':id/external-two-to-one')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canView')
  async getExternalTwoToOneStatus(@Param('id') id: string) {
    const [active, internalActive, intervals] = await Promise.all([
      this.careSessionService.isExternalTwoToOneActive(id),
      this.careSessionService.isInternalTwoToOneActive(id),
      this.careSessionService.getExternalTwoToOneIntervals(id),
    ]);
    return successResponse(
      {
        externalTwoToOne: active,
        internalTwoToOne: internalActive,
        intervals,
      },
      'External 2:1 status fetched',
    );
  }

  //===================Delete area===================

  @Delete(':id')
  @RolesDecorator(...VISIT_WORK_ROLES)
  @RequirePermission(RbacModule.WORK, 'canDelete')
  remove(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.visitService.remove(id, user.id);
  }
}
