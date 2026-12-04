import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import {
  CreateGeofenceNotificationSettingDto,
  ReplaceGeofenceNotificationSettingsDto,
  UpdateGeofenceNotificationSettingDto,
} from './dto/geofence-notification-setting.dto';
import { GeofenceNotificationsService } from './geofence-notifications.service';

@Controller('geofence-notifications')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class GeofenceNotificationsController {
  constructor(
    private readonly geofenceNotificationsService: GeofenceNotificationsService,
  ) {}

  @Get()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  findAll(@User() user: AuthTokenPayload) {
    return this.geofenceNotificationsService.findAll(user.org_id as string);
  }

  @Post()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canCreate')
  create(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateGeofenceNotificationSettingDto,
  ) {
    return this.geofenceNotificationsService.create(
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Put('bulk')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  replaceAll(
    @User() user: AuthTokenPayload,
    @Body() dto: ReplaceGeofenceNotificationSettingsDto,
  ) {
    return this.geofenceNotificationsService.replaceAll(
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Patch(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  update(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateGeofenceNotificationSettingDto,
  ) {
    return this.geofenceNotificationsService.update(
      id,
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Delete(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canDelete')
  remove(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.geofenceNotificationsService.remove(
      id,
      user.org_id as string,
      user.id as string,
    );
  }
}
