import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import {
  ConfirmOfflineComplianceDto,
  ListOfflineActionsQueryDto,
  ResolveOfflineActionDto,
  SubmitOfflineActionsDto,
} from './dto/offline-sync.dto';
import { OfflineSyncBatchDto } from './dto/offline-sync-batch.dto';
import { OfflineSyncService } from './offline-sync.service';

@ApiTags('Offline Sync')
@ApiBearerAuth()
@Controller('offline-sync')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class OfflineSyncController {
  constructor(private readonly offlineSyncService: OfflineSyncService) {}

  @Get('bundle')
  @ApiOperation({
    summary:
      'DSP: offline bundle of assigned clients (name, address, essential details, care plan, emergency plans) with syncedAt',
  })
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canView')
  getBundle(@User() user: AuthTokenPayload) {
    return this.offlineSyncService.getBundle(user);
  }

  @Post('batch')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({
    summary: 'Flush queued offline break events and incident reports',
    description:
      'Each item carries a device-generated `clientRequestId` and the time it was captured. Items are applied in capture order, each on its own, and the response has one result per item in request order. `synced` and `duplicate` mean the device can clear the item; `rejected` means resending will not help (show it to the user); `failed` means keep the item queued and retry. DSPs may only sync items for their own shifts.',
  })
  async syncBatch(
    @Body() body: OfflineSyncBatchDto,
    @User() user: AuthTokenPayload,
  ) {
    const result = await this.offlineSyncService.syncBatch(body.items, user);
    return successResponse(result, 'Offline items processed.');
  }

  @Post('actions')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Upload queued offline clock, break and incident actions. Each action id is applied at most once; the result lists synced, conflict, failed and rejected actions.',
  })
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  submit(
    @User() user: AuthTokenPayload,
    @Body() body: SubmitOfflineActionsDto,
  ) {
    return this.offlineSyncService.submitActions(user, body.actions);
  }

  @Get('actions')
  @ApiOperation({
    summary:
      'List offline actions with their sync status (own actions; reviewers see the organization).',
  })
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  list(
    @User() user: AuthTokenPayload,
    @Query() query: ListOfflineActionsQueryDto,
  ) {
    return this.offlineSyncService.listActions(user, query);
  }

  @Get('status')
  @ApiOperation({
    summary: 'Counts of my pending, synced, failed and conflicted actions.',
  })
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  status(@User() user: AuthTokenPayload) {
    return this.offlineSyncService.getStatusSummary(user);
  }

  @Get('actions/:id')
  @ApiOperation({ summary: 'One offline action with its audit trail.' })
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  getOne(
    @User() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.offlineSyncService.getAction(user, id);
  }

  @Post('actions/:id/retry')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Retry a pending or failed offline action now.' })
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  @RequirePermission(RbacModule.WORK, 'canCreate')
  retry(
    @User() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.offlineSyncService.retryAction(user, id);
  }

  @Post('actions/:id/resolve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Resolve a conflicted or failed action: KEEP_SERVER discards it, KEEP_CLIENT applies it. The note is audited.',
  })
  @RolesDecorator(Roles.CARE_COORDINATOR, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  resolve(
    @User() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ResolveOfflineActionDto,
  ) {
    return this.offlineSyncService.resolveAction(user, id, body);
  }

  @Post('actions/:id/confirm-compliance')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'EVV / payer compliance review of an offline time record. Only CONFIRMED records become official.',
  })
  @RolesDecorator(Roles.CARE_COORDINATOR, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  confirmCompliance(
    @User() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ConfirmOfflineComplianceDto,
  ) {
    return this.offlineSyncService.confirmCompliance(user, id, body);
  }
}
