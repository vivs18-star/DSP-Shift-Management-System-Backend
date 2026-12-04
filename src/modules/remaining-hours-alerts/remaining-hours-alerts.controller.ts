import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { UpsertRemainingHoursAlertSettingDto } from './dto/remaining-hours-alert-setting.dto';
import { RemainingHoursAlertsService } from './remaining-hours-alerts.service';

@Controller('remaining-hours-alerts')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class RemainingHoursAlertsController {
  constructor(
    private readonly remainingHoursAlertsService: RemainingHoursAlertsService,
  ) {}

  @Get()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  findForOrg(@User() user: AuthTokenPayload) {
    return this.remainingHoursAlertsService.findForOrg(user.org_id as string);
  }

  @Put()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  upsert(
    @User() user: AuthTokenPayload,
    @Body() dto: UpsertRemainingHoursAlertSettingDto,
  ) {
    return this.remainingHoursAlertsService.upsert(
      user.org_id as string,
      user.id as string,
      dto,
    );
  }
}
