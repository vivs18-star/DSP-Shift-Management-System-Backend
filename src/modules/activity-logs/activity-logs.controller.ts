import {
  Controller,
  Get,
  Query,
  Param,
  UseGuards,
  BadRequestException,
  UsePipes,
} from '@nestjs/common';
import { listQueryValidationPipe } from '@common/pipes/list-query-validation.pipe';
import { ActivityLogsService } from './activity-logs.service';
import { GetActivityLogsDto } from './dto/get-activity-logs.dto';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { PermissionsGuard } from '@common/guards/permissions.guard';

@Controller('activity-logs')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class ActivityLogsController {
  constructor(private readonly activityLogsService: ActivityLogsService) {}

  @Get()
  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AUDIT_LOGS, 'canView')
  @UsePipes(listQueryValidationPipe)
  findAll(@User() user: AuthTokenPayload, @Query() query: GetActivityLogsDto) {
    if (!user?.org_id) {
      throw new BadRequestException('Organization ID not found in token');
    }
    return this.activityLogsService.findAll(user.org_id, query);
  }

  @Get(':id')
  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AUDIT_LOGS, 'canView')
  findOne(@User() user: AuthTokenPayload, @Param('id') id: string) {
    if (!user?.org_id) {
      throw new BadRequestException('Organization ID not found in token');
    }
    return this.activityLogsService.findOne(user.org_id, id);
  }
}
