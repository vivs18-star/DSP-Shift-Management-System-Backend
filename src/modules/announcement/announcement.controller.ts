import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { FilesService } from '@modules/files/files.service';
import { AnnouncementService } from './announcement.service';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';
import { UpdateAnnouncementDto } from './dto/update-announcement.dto';
import { ListAnnouncementsDto } from './dto/list-announcements.dto';
import { DashboardSummaryDto } from './dto/dashboard-summary.dto';
import { ReactAnnouncementDto } from './dto/react-announcement.dto';
import { AddAnnouncementCommentDto } from './dto/add-announcement-comment.dto';
import type { Response } from 'express';

const END_USER_ROLES = [
  Roles.SUPERADMIN,
  Roles.ADMIN,
  Roles.DSP,
  Roles.CARE_COORDINATOR,
];

@ApiTags('Announcements')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('announcements')
export class AnnouncementController {
  constructor(
    private readonly announcementService: AnnouncementService,
    private readonly filesService: FilesService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create an announcement' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canCreate')
  create(@Body() dto: CreateAnnouncementDto, @User() user: AuthTokenPayload) {
    return this.announcementService.create(dto, user);
  }

  // ── DSP / end-user endpoints ─────────────────────────────────────
  // NOTE: 'me/*' must be declared before ':id' so it isn't captured as an id param.

  @Get('me/pending-acknowledgements')
  @ApiOperation({
    summary: 'DSP: list announcements requiring explicit acknowledgement',
  })
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  listPendingAcknowledgements(@User() user: AuthTokenPayload) {
    return this.announcementService.listPendingAcknowledgementsForMe(user);
  }

  @Get('me')
  @ApiOperation({ summary: 'List announcements targeted to me + org-wide' })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  listForMe(@User() user: AuthTokenPayload) {
    return this.announcementService.listForMe(user);
  }

  // ── Admin CRUD ────────────────────────────────────────────────────

  @Get()
  @ApiOperation({ summary: 'Admin: list announcements' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  findAll(
    @User() user: AuthTokenPayload,
    @Query() query: ListAnnouncementsDto,
  ) {
    return this.announcementService.findAllForAdmin(
      user.org_id as string,
      query,
    );
  }

  @Get('dashboard-summary')
  @ApiOperation({
    summary: 'Admin: recent active announcements with engagement counts',
  })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  getDashboardSummary(
    @User() user: AuthTokenPayload,
    @Query() query: DashboardSummaryDto,
  ) {
    const limit = Number(query.limit ?? 5) || 5;
    return this.announcementService.getDashboardSummary(
      user.org_id as string,
      limit,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Admin: get announcement detail' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  findOne(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.announcementService.findOneForAdmin(id, user.org_id as string);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Admin: update announcement' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canEdit')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateAnnouncementDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.announcementService.update(
      id,
      user.org_id as string,
      dto,
      user,
    );
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Admin: delete (soft) announcement' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canDelete')
  remove(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.announcementService.remove(id, user.org_id as string);
  }

  // ── Admin: viewer + comment endpoints ──────────────────────────────

  @Get(':id/viewers')
  @ApiOperation({ summary: 'Admin: opened vs pending viewer lists' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  getViewers(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.announcementService.getViewerLists(id, user.org_id as string);
  }

  @Get(':id/reactions')
  @ApiOperation({
    summary: 'Admin/Superadmin: named users grouped by reaction emoji',
  })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  getReactions(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.announcementService.getReactionLists(id, user.org_id as string);
  }

  @Get(':id/engagement')
  @ApiOperation({ summary: 'Admin: engagement buckets with user lists' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  getEngagement(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.announcementService.getEngagement(id, user.org_id as string);
  }

  @Get(':id/comments')
  @ApiOperation({
    summary:
      'List admin comments on an announcement (admins see authors; end users see copy only)',
  })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  listComments(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.announcementService.listComments(id, user);
  }

  @Post(':id/comments')
  @ApiOperation({ summary: 'Admin: add a comment to an announcement' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canEdit')
  addComment(
    @Param('id') id: string,
    @Body() dto: AddAnnouncementCommentDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.announcementService.addComment(
      id,
      user.org_id as string,
      user,
      dto,
    );
  }

  // ── DSP / end-user: react + mark opened ────────────────────────────

  @Post(':id/react')
  @ApiOperation({
    summary: 'React to an announcement with a preselected emoji',
  })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  react(
    @Param('id') id: string,
    @Body() dto: ReactAnnouncementDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.announcementService.react(id, user, dto.emoji);
  }

  @Delete(':id/react')
  @ApiOperation({ summary: 'Remove my reaction from an announcement' })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  removeReaction(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.announcementService.removeReaction(id, user);
  }

  @Post(':id/open')
  @ApiOperation({ summary: 'Mark an announcement as opened/viewed by me' })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  markOpened(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.announcementService.markOpened(id, user);
  }

  @Post(':id/acknowledge')
  @ApiOperation({
    summary: 'DSP: explicitly acknowledge a require-ack announcement',
  })
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  acknowledge(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.announcementService.acknowledge(id, user);
  }

  @Get(':id/image')
  @ApiOperation({ summary: 'Download announcement hero image (authorized)' })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.ANNOUNCEMENTS, 'canView')
  async downloadImage(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const record = await this.announcementService.findImageFileForDownload(
      id,
      user,
    );
    await this.filesService.streamFileToResponse(record, res);
  }
}
