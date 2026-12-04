import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import type { AuthTokenPayload } from '@common/types';
import { FamilyReportNoteDto } from './dto/family-report-note.dto';
import { UpsertFamilyShiftFreeformNoteDto } from './dto/family-shift-freeform-note.dto';
import { FamilyPortalService } from './family-portal.service';

@ApiTags('Family Portal')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('family-portal')
export class FamilyPortalController {
  constructor(private readonly familyPortalService: FamilyPortalService) {}

  @Get('context')
  @RolesDecorator(Roles.FAMILY)
  @RequirePermission(RbacModule.WORK, 'canView')
  getContext(@User() user: AuthTokenPayload) {
    return this.familyPortalService.getPortalContext(user);
  }

  @Get('portal-settings')
  @RolesDecorator(Roles.FAMILY)
  @RequirePermission(RbacModule.WORK, 'canView')
  getPortalSettings(@User() user: AuthTokenPayload) {
    return this.familyPortalService.getPortalSettings(user);
  }

  @Get('client-monthly-usage')
  @RolesDecorator(Roles.FAMILY)
  @RequirePermission(RbacModule.WORK, 'canView')
  getClientMonthlyUsage(@User() user: AuthTokenPayload) {
    return this.familyPortalService.getClientMonthlyUsage(user);
  }

  @Get('shifts/current')
  @RolesDecorator(Roles.FAMILY)
  @RequirePermission(RbacModule.WORK, 'canView')
  getCurrentShift(@User() user: AuthTokenPayload) {
    return this.familyPortalService.getCurrentShiftNotes(user);
  }

  @Get('shifts/previous')
  @RolesDecorator(Roles.FAMILY)
  @RequirePermission(RbacModule.WORK, 'canView')
  getPreviousShifts(
    @User() user: AuthTokenPayload,
    @Query('limit') limit?: string,
    @Query('page') page?: string,
    @Query('shiftType') shiftType?: string,
  ) {
    const parsedLimit = limit ? Number.parseInt(limit, 10) : 10;
    const parsedPage = page ? Number.parseInt(page, 10) : 1;
    const parsedType =
      shiftType === 'current' || shiftType === 'previous' ? shiftType : 'all';
    return this.familyPortalService.getPreviousShiftNotes(
      user,
      Number.isFinite(parsedLimit) ? parsedLimit : 10,
      Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
      parsedType,
    );
  }

  @Get('shifts/:visitId')
  @RolesDecorator(Roles.FAMILY)
  @RequirePermission(RbacModule.WORK, 'canView')
  getShiftDetail(
    @User() user: AuthTokenPayload,
    @Param('visitId') visitId: string,
  ) {
    return this.familyPortalService.getShiftDetail(user, visitId);
  }

  @Put('shifts/:visitId/freeform-notes')
  @RolesDecorator(Roles.FAMILY)
  upsertShiftFreeformNote(
    @User() user: AuthTokenPayload,
    @Param('visitId') visitId: string,
    @Body() dto: UpsertFamilyShiftFreeformNoteDto,
  ) {
    return this.familyPortalService.upsertShiftFreeformNote(user, visitId, dto);
  }

  @Post('report-note')
  @RolesDecorator(Roles.FAMILY)
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canCreate')
  submitReportNote(
    @User() user: AuthTokenPayload,
    @Body() dto: FamilyReportNoteDto,
  ) {
    return this.familyPortalService.submitReportNote(user, dto);
  }

  @Get('reported-issues')
  @RolesDecorator(Roles.FAMILY)
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  getReportedIssues(
    @User() user: AuthTokenPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? Number.parseInt(limit, 10) : 10;
    const parsedPage = page ? Number.parseInt(page, 10) : 1;
    return this.familyPortalService.getReportedIssues(
      user,
      Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
      Number.isFinite(parsedLimit) ? parsedLimit : 10,
    );
  }
}
