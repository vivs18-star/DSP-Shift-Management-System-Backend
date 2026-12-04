import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthRequest } from '@common/interface/request.interface';
import { OfflineClockService } from './offline-clock.service';
import {
  OfflineCacheQueryDto,
  OfflineClockEventListQueryDto,
  OfflineClockSyncDto,
  ReviewOfflineClockEventDto,
} from './dto/offline-clock.dto';

@ApiTags('Offline Clock')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('offline-clock')
export class OfflineClockController {
  constructor(private readonly service: OfflineClockService) {}

  @Get('cache')
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({
    summary:
      'Current and upcoming shifts plus assigned clients for the device offline cache.',
  })
  async getCache(
    @Query() query: OfflineCacheQueryDto,
    @Req() req: AuthRequest,
  ) {
    const cache = await this.service.getOfflineCache(req.user, query.days);
    return successResponse(cache, 'Offline cache generated');
  }

  @Post('sync')
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({
    summary:
      'Upload queued offline clock-in/clock-out actions (idempotent per clientEventId). Entries stay unofficial until reviewed.',
  })
  async sync(@Body() body: OfflineClockSyncDto, @Req() req: AuthRequest) {
    const results = await this.service.syncClockEvents(body, req.user);
    return successResponse({ results }, 'Offline clock actions synced');
  }

  @Get('events')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({
    summary:
      'List offline clock actions (DSPs see only their own; reviewers see the org).',
  })
  async list(
    @Query() query: OfflineClockEventListQueryDto,
    @Req() req: AuthRequest,
  ) {
    const rows = await this.service.listEvents(req.user, query);
    return successResponse(rows);
  }

  @Patch('events/:id/review')
  @RolesDecorator(Roles.CARE_COORDINATOR, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  @ApiOperation({
    summary:
      'Validate or reject an offline clock action after EVV, payer and operational compliance checks.',
  })
  async review(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ReviewOfflineClockEventDto,
    @Req() req: AuthRequest,
  ) {
    const row = await this.service.reviewEvent(id, body, req.user);
    return successResponse(row, 'Offline clock action reviewed');
  }
}
