import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { SystemConfigService } from './system-config.service';
import { CreateSystemConfigDto } from './dto/create-system-config.dto';
import { ReorderSystemConfigDto } from './dto/reorder-system-config.dto';
import { UpdateSystemConfigDto } from './dto/update-system-config.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { Roles, RbacModule } from '@common/constants';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { SystemConfigCategory } from './entities/system-config.entity';

@Controller('system-config')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
export class SystemConfigController {
  constructor(private readonly service: SystemConfigService) {}

  @Get()
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  async getByCategory(
    @User() user: AuthTokenPayload,
    @Query('category') category: SystemConfigCategory,
  ) {
    const orgId = user.org_id as string;
    return this.service.findByCategory(orgId, category);
  }

  /**
   * Display labels (e.g. care plan category names + colors) needed by DSP and
   * care coordinator screens. Allowlisted categories only, no Settings access.
   */
  @Get('lookup')
  @RolesDecorator(
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.ADMIN,
    Roles.SUPERADMIN,
  )
  async getLookupByCategory(
    @User() user: AuthTokenPayload,
    @Query('category') category: SystemConfigCategory,
  ) {
    const orgId = user.org_id as string;
    return this.service.findLookupByCategory(orgId, category);
  }

  @Get('all')
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  async getAll(@User() user: AuthTokenPayload) {
    const orgId = user.org_id as string;
    return this.service.findAll(orgId);
  }

  @Post()
  @RequirePermission(RbacModule.SETTINGS, 'canCreate')
  async create(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateSystemConfigDto,
  ) {
    const orgId = user.org_id as string;
    return this.service.create(orgId, dto);
  }

  @Patch('reorder')
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  async reorder(
    @User() user: AuthTokenPayload,
    @Body() dto: ReorderSystemConfigDto,
  ) {
    const orgId = user.org_id as string;
    return this.service.reorder(orgId, dto);
  }

  @Patch(':id')
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  async update(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateSystemConfigDto,
  ) {
    const orgId = user.org_id as string;
    return this.service.update(id, orgId, dto);
  }

  @Delete(':id')
  @RequirePermission(RbacModule.SETTINGS, 'canDelete')
  async remove(@User() user: AuthTokenPayload, @Param('id') id: string) {
    const orgId = user.org_id as string;
    return this.service.remove(id, orgId);
  }
}
