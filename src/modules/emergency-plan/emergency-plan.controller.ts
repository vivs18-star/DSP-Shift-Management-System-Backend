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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import {
  CreateEmergencyPlanDto,
  ListEmergencyPlansQueryDto,
  UpdateEmergencyPlanDto,
} from './dto/emergency-plan.dto';
import { EmergencyPlanService } from './emergency-plan.service';

@ApiTags('Emergency Plans')
@ApiBearerAuth()
@Controller('emergency-plans')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class EmergencyPlanController {
  constructor(private readonly emergencyPlanService: EmergencyPlanService) {}

  @Get()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  findAll(
    @User() user: AuthTokenPayload,
    @Query() query: ListEmergencyPlansQueryDto,
  ) {
    return this.emergencyPlanService.findAll(user.org_id as string, query);
  }

  @Get(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  findOne(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.emergencyPlanService.findOne(id, user.org_id as string);
  }

  @Post()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canCreate')
  create(@User() user: AuthTokenPayload, @Body() dto: CreateEmergencyPlanDto) {
    return this.emergencyPlanService.create(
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
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmergencyPlanDto,
  ) {
    return this.emergencyPlanService.update(
      id,
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Delete(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canDelete')
  remove(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.emergencyPlanService.remove(
      id,
      user.org_id as string,
      user.id as string,
    );
  }
}
