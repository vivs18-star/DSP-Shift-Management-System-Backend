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
  Res,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { User } from '@common/decorators';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RbacModule, Roles, SYSTEM_ROLE_SLUGS } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import type { Response } from 'express';
import { ReleaseUpdateService } from './release-update.service';
import {
  CreateReleaseDto,
  DismissReleaseUpdatesDto,
  ListReleasesAdminDto,
  MarkReleaseUpdateViewedDto,
  UpdateReleaseDto,
} from './dto/release-update.dto';
import { createReleaseVideoMulterOptions } from './release-video-upload.storage';

function requireUserId(user: AuthTokenPayload): string {
  if (!user?.id) {
    throw new UnauthorizedException('User required');
  }
  return user.id;
}

@ApiTags('Release Updates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('release-updates')
export class ReleaseUpdateController {
  constructor(private readonly releaseUpdateService: ReleaseUpdateService) {}

  @Get('admin')
  @ApiOperation({ summary: 'Admin: list releases with nested updates' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.RELEASE_UPDATES, 'canView')
  listForAdmin(@Query() query: ListReleasesAdminDto) {
    return this.releaseUpdateService.listForAdmin(query);
  }

  @Post('admin')
  @ApiOperation({ summary: 'Admin: create a release with nested updates' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.RELEASE_UPDATES, 'canCreate')
  createManual(@Body() dto: CreateReleaseDto, @User() user: AuthTokenPayload) {
    return this.releaseUpdateService.createManual(dto, requireUserId(user));
  }

  @Post('admin/updates/:updateId/video')
  @ApiOperation({ summary: 'Admin: upload a release walkthrough video' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.RELEASE_UPDATES, 'canEdit')
  @UseInterceptors(FileInterceptor('video', createReleaseVideoMulterOptions()))
  uploadVideo(
    @Param('updateId', ParseUUIDPipe) updateId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @User() user: AuthTokenPayload,
  ) {
    return this.releaseUpdateService.uploadVideo(updateId, file, {
      userId: requireUserId(user),
    });
  }

  @Get('admin/updates/:updateId/video')
  @ApiOperation({
    summary:
      'Admin: stream an uploaded release video for preview (no read receipt, no notification)',
  })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.RELEASE_UPDATES, 'canView')
  streamVideoForAdmin(
    @Param('updateId', ParseUUIDPipe) updateId: string,
    @Res() res: Response,
  ) {
    return this.releaseUpdateService.streamVideoForAdmin(updateId, res);
  }

  @Delete('admin/updates/:updateId/video')
  @ApiOperation({ summary: 'Admin: remove a release walkthrough video' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.RELEASE_UPDATES, 'canEdit')
  removeVideo(
    @Param('updateId', ParseUUIDPipe) updateId: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.releaseUpdateService.removeVideo(updateId, requireUserId(user));
  }

  @Get('admin/:releaseId')
  @ApiOperation({ summary: 'Admin: get a release with nested updates' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.RELEASE_UPDATES, 'canView')
  findOneForAdmin(@Param('releaseId', ParseUUIDPipe) releaseId: string) {
    return this.releaseUpdateService.findOneForAdmin(releaseId);
  }

  @Patch('admin/:releaseId')
  @ApiOperation({ summary: 'Admin: edit a release and nested updates' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.RELEASE_UPDATES, 'canEdit')
  updateManual(
    @Param('releaseId', ParseUUIDPipe) releaseId: string,
    @Body() dto: UpdateReleaseDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.releaseUpdateService.updateManual(
      releaseId,
      dto,
      requireUserId(user),
    );
  }

  @Delete('admin/:releaseId')
  @ApiOperation({ summary: 'Admin: delete a release and its updates' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.RELEASE_UPDATES, 'canDelete')
  deleteRelease(@Param('releaseId', ParseUUIDPipe) releaseId: string) {
    return this.releaseUpdateService.deleteRelease(releaseId);
  }

  @Get('unseen')
  @RolesDecorator(...SYSTEM_ROLE_SLUGS)
  @ApiOperation({
    summary: 'List published release updates the current user has not viewed',
  })
  listUnseen(@User() user: AuthTokenPayload) {
    return this.releaseUpdateService.listUnseenForUser(
      requireUserId(user),
      user.role_id,
    );
  }

  @Get()
  @RolesDecorator(...SYSTEM_ROLE_SLUGS)
  @ApiOperation({
    summary: 'List all published release updates with viewed state for me',
  })
  listAll(@User() user: AuthTokenPayload) {
    return this.releaseUpdateService.listAllForUser(
      requireUserId(user),
      user.role_id,
    );
  }

  @Post('dismiss')
  @RolesDecorator(...SYSTEM_ROLE_SLUGS)
  @ApiOperation({
    summary:
      'Dismiss unseen release updates so the What’s New popup does not return',
  })
  dismiss(
    @Body() dto: DismissReleaseUpdatesDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.releaseUpdateService.dismissForUser(
      requireUserId(user),
      dto?.releaseIds,
      user.role_id,
    );
  }

  @Get(':id/video')
  @RolesDecorator(...SYSTEM_ROLE_SLUGS)
  @ApiOperation({ summary: 'Stream an uploaded published release video' })
  streamVideo(
    @Param('id', ParseUUIDPipe) id: string,
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    return this.releaseUpdateService.streamPublishedVideo(
      id,
      res,
      user.role_id,
    );
  }

  @Post(':id/viewed')
  @RolesDecorator(...SYSTEM_ROLE_SLUGS)
  @ApiOperation({
    summary: 'Mark a release update as viewed (optionally watched)',
  })
  markViewed(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkReleaseUpdateViewedDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.releaseUpdateService.markViewed(
      id,
      requireUserId(user),
      Boolean(dto?.watched),
      user.role_id,
    );
  }
}
