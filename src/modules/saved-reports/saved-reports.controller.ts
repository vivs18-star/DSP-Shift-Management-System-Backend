import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { Roles, RbacModule } from '@common/constants';
import { SavedReportsService } from './saved-reports.service';
import { CreateReportFolderDto } from './dto/create-report-folder.dto';
import { UpdateReportFolderDto } from './dto/update-report-folder.dto';
import {
  PreviewReportDto,
  ShareSavedReportDto,
  UpsertSavedReportDto,
} from './dto/upsert-saved-report.dto';

const REPORT_ROLES = [
  Roles.ADMIN,
  Roles.SUPERADMIN,
  Roles.CARE_COORDINATOR,
  Roles.DSP,
] as const;

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(...REPORT_ROLES)
export class SavedReportsController {
  constructor(private readonly savedReportsService: SavedReportsService) {}

  @Get('report-folders')
  @RequirePermission(RbacModule.REPORTS, 'canView')
  listFolders(@User() user: AuthTokenPayload) {
    return this.savedReportsService.listFolders(
      this.savedReportsService.actorFromUser(user),
    );
  }

  @Post('report-folders')
  @RequirePermission(RbacModule.REPORTS, 'canCreate')
  createFolder(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateReportFolderDto,
  ) {
    return this.savedReportsService.createFolder(
      this.savedReportsService.actorFromUser(user),
      dto,
    );
  }

  @Patch('report-folders/:id')
  @RequirePermission(RbacModule.REPORTS, 'canEdit')
  updateFolder(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReportFolderDto,
  ) {
    return this.savedReportsService.updateFolder(
      this.savedReportsService.actorFromUser(user),
      id,
      dto,
    );
  }

  @Delete('report-folders/:id')
  @RequirePermission(RbacModule.REPORTS, 'canDelete')
  deleteFolder(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.savedReportsService.deleteFolder(
      this.savedReportsService.actorFromUser(user),
      id,
    );
  }

  @Get('saved-reports/catalog')
  @RequirePermission(RbacModule.REPORTS, 'canView')
  catalog(@User() user: AuthTokenPayload) {
    return this.savedReportsService.getCatalog(
      this.savedReportsService.actorFromUser(user),
    );
  }

  @Get('saved-reports/dashboard')
  @RequirePermission(RbacModule.REPORTS, 'canView')
  dashboard(@User() user: AuthTokenPayload) {
    return this.savedReportsService.dashboardSummaries(
      this.savedReportsService.actorFromUser(user),
    );
  }

  @Get('saved-reports')
  @RequirePermission(RbacModule.REPORTS, 'canView')
  listReports(
    @User() user: AuthTokenPayload,
    @Query('folderId') folderId?: string,
  ) {
    return this.savedReportsService.listReports(
      this.savedReportsService.actorFromUser(user),
      folderId,
    );
  }

  @Get('saved-reports/:id/export')
  @RequirePermission(RbacModule.REPORTS, 'canView')
  exportReport(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.savedReportsService.exportReport(
      this.savedReportsService.actorFromUser(user),
      id,
    );
  }

  @Get('saved-reports/:id')
  @RequirePermission(RbacModule.REPORTS, 'canView')
  getReport(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.savedReportsService.getReport(
      this.savedReportsService.actorFromUser(user),
      id,
    );
  }

  @Post('saved-reports/preview')
  @RequirePermission(RbacModule.REPORTS, 'canView')
  preview(@User() user: AuthTokenPayload, @Body() dto: PreviewReportDto) {
    return this.savedReportsService.preview(
      this.savedReportsService.actorFromUser(user),
      dto,
    );
  }

  @Post('saved-reports')
  @RequirePermission(RbacModule.REPORTS, 'canCreate')
  createReport(
    @User() user: AuthTokenPayload,
    @Body() dto: UpsertSavedReportDto,
  ) {
    return this.savedReportsService.createReport(
      this.savedReportsService.actorFromUser(user),
      dto,
    );
  }

  @Patch('saved-reports/:id')
  @RequirePermission(RbacModule.REPORTS, 'canEdit')
  updateReport(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpsertSavedReportDto,
  ) {
    return this.savedReportsService.updateReport(
      this.savedReportsService.actorFromUser(user),
      id,
      dto,
    );
  }

  @Delete('saved-reports/:id')
  @RequirePermission(RbacModule.REPORTS, 'canDelete')
  deleteReport(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.savedReportsService.deleteReport(
      this.savedReportsService.actorFromUser(user),
      id,
    );
  }

  @Post('saved-reports/:id/share')
  @RequirePermission(RbacModule.REPORTS, 'canEdit')
  shareReport(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareSavedReportDto,
  ) {
    return this.savedReportsService.shareReport(
      this.savedReportsService.actorFromUser(user),
      id,
      dto,
    );
  }
}
