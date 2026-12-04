import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { OfflineService } from './offline.service';

@ApiTags('Offline (Mobile)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('offline')
export class OfflineController {
  constructor(private readonly offlineService: OfflineService) {}

  @Get('bundle')
  @ApiOperation({
    summary:
      'DSP/Family: offline snapshot of assigned clients and their emergency plans, with cache-expiry metadata',
  })
  @RolesDecorator(Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.WORK, 'canView')
  // PHI: never let shared/proxy caches store this response.
  @Header('Cache-Control', 'no-store, private')
  @Header('Pragma', 'no-cache')
  getBundle(@User() user: AuthTokenPayload) {
    return this.offlineService.getBundle(user);
  }
}
