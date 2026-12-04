import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { OfflineCacheService } from './offline-cache.service';

@ApiTags('Offline Cache')
@ApiBearerAuth()
@Controller('offline-cache')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class OfflineCacheController {
  constructor(private readonly offlineCacheService: OfflineCacheService) {}

  @Get('key')
  @ApiOperation({
    summary:
      'Per-session key used to decrypt the offline client cache on the device',
  })
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  getKey(@User() user: AuthTokenPayload) {
    return this.offlineCacheService.getCacheKey(user);
  }

  @Get('snapshot')
  @ApiOperation({
    summary:
      'Encrypted snapshot of assigned clients and current approved emergency plans, with freshness metadata',
  })
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  getSnapshot(@User() user: AuthTokenPayload) {
    return this.offlineCacheService.getSnapshot(user);
  }
}
