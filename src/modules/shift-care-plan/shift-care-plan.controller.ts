import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ShiftCarePlanService } from './shift-care-plan.service';
import { BulkUpsertSnapshotDto } from './dto/bulk-upsert-snapshot.dto';
import { UpdateShiftCarePlanItemDto } from './dto/update-shift-care-plan-item.dto';
import { ListPriorItemsDto } from './dto/list-prior-items.dto';
import { AutofillCandidateQueryDto } from './dto/autofill-candidate.dto';
import { CarePlanAlignDto } from './dto/care-plan-align.dto';
import { GenerateShiftNoteDto } from './dto/generate-shift-note.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthRequest } from '@common/interface/request.interface';
import { CARE_PLAN_TIMING_OPTIONS } from '@modules/patient/care-plan-timing.util';

@ApiTags('Shift Care Plan')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller()
export class ShiftCarePlanController {
  constructor(private readonly service: ShiftCarePlanService) {}

  @Post('shift-care-plan-snapshot/bulk-upsert')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({ summary: 'Upsert snapshot + items (offline sync).' })
  async bulkUpsertSnapshot(
    @Body() body: BulkUpsertSnapshotDto,
    @Req() req: AuthRequest,
  ) {
    const result = await this.service.bulkUpsertSnapshot(body, req.user);
    return successResponse(result, 'Snapshot upserted.');
  }

  @Get('care-plan-timing-options')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({
    summary:
      'List the supported structured timing options for care plan items (Goals, Tasks, Checklist).',
  })
  getTimingOptions() {
    return successResponse(CARE_PLAN_TIMING_OPTIONS);
  }

  @Get('visit/:id/snapshot')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.FAMILY,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({ summary: 'Get snapshot + items for a visit.' })
  async getSnapshot(@Param('id') visitId: string, @Req() req: AuthRequest) {
    const result = await this.service.getSnapshotForVisit(visitId, req.user);
    return successResponse(result);
  }

  @Get('shift-care-plan-snapshot/autofill-candidate')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({
    summary:
      'Check whether the current shift exactly matches the most recent completed shift for autofill.',
  })
  async getAutofillCandidate(
    @Query() query: AutofillCandidateQueryDto,
    @Req() req: AuthRequest,
  ) {
    const result = await this.service.getAutofillCandidate(
      query.visitId,
      req.user,
      Boolean(query.rephraseNotes),
    );
    return successResponse(result);
  }

  @Get('shift-care-plan-item')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({ summary: 'List recent COMPLETED items for a client.' })
  async listPriorItems(
    @Query() query: ListPriorItemsDto,
    @Req() req: AuthRequest,
  ) {
    const rows = await this.service.listPriorItemsForClient(
      query.clientId,
      query.sinceIso,
      req.user,
    );
    return successResponse(rows);
  }

  @Post('visit/:visitId/shift-care-plan-items/suggest')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @ApiOperation({
    summary: 'Generate AI-assisted completion comment for a care plan item.',
  })
  async alignCarePlanItem(
    @Param('visitId') visitId: string,
    @Body() body: CarePlanAlignDto,
    @Req() req: AuthRequest,
  ) {
    const result = await this.service.generateAlignSuggestion(
      visitId,
      body.carePlanId,
      req.user,
      body.status,
      body.comment,
    );
    return successResponse(result);
  }

  @Post('visit/:visitId/shift-notes/generate')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @ApiOperation({
    summary:
      'Generate an AI-drafted DSP shift note (rewrite) or only the missing details (append).',
  })
  async generateShiftNote(
    @Param('visitId') visitId: string,
    @Body() body: GenerateShiftNoteDto,
    @Req() req: AuthRequest,
  ) {
    const result = await this.service.generateShiftNote(visitId, req.user, {
      mode: body.mode,
      existingNotes: body.existingNotes,
    });
    return successResponse(result, 'Shift note generated.');
  }

  @Get('shift-care-plan-item/:id/audit-logs')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({
    summary: 'List AI completion comment audit history for an item.',
  })
  async listItemAuditLogs(
    @Param('id') itemId: string,
    @Req() req: AuthRequest,
  ) {
    const rows = await this.service.listAuditLogsForItem(itemId, req.user);
    return successResponse(rows);
  }

  @Patch('shift-care-plan-item/:id')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @ApiOperation({
    summary: 'Update completion fields on a shift care plan item.',
  })
  async updateItem(
    @Param('id') itemId: string,
    @Body() body: UpdateShiftCarePlanItemDto,
    @Req() req: AuthRequest,
  ) {
    const row = await this.service.updateItem(itemId, body, req.user);
    return successResponse(row, 'Item updated.');
  }
}
