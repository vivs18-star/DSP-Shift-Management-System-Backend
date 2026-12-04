import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { User } from '@common/decorators';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import type { AuthTokenPayload } from '@common/types';
import { SaveDashboardLayoutDto } from './dto/save-dashboard-layout.dto';
import { SaveDashboardQuickActionPreferencesDto } from './dto/save-dashboard-quick-action-preferences.dto';
import {
  GetManagedDashboardLayoutQueryDto,
  SaveManagedRoleDashboardLayoutDto,
  SaveManagedUserDashboardLayoutDto,
} from './dto/manage-dashboard-layout.dto';
import { DashboardService } from './dashboard.service';

@ApiTags('Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @ApiOperation({
    summary:
      'Get dashboard statistics (active DSPs, clients, care coordinators)',
  })
  @Get('stats')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  async getStats(@User() user: AuthTokenPayload) {
    const { org_id } = user;

    if (!org_id) {
      throw new HttpException('Organization not found', HttpStatus.NOT_FOUND);
    }

    return this.dashboardService.getStats(org_id);
  }

  @ApiOperation({
    summary: 'Get permission-filtered admin dashboard widget catalog',
  })
  @Get('widget-catalog')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  getWidgetCatalog(@User() user: AuthTokenPayload) {
    return this.dashboardService.getWidgetCatalog(user);
  }

  @ApiOperation({
    summary: 'Get effective admin dashboard layout for current user',
  })
  @Get('layout')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  getLayout(@User() user: AuthTokenPayload) {
    return this.dashboardService.getLayout(user);
  }

  @ApiOperation({
    summary: 'Save current user admin dashboard layout override',
  })
  @Put('layout/user')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  saveUserLayout(
    @User() user: AuthTokenPayload,
    @Body() dto: SaveDashboardLayoutDto,
  ) {
    return this.dashboardService.saveUserLayout(user, dto);
  }

  @ApiOperation({
    summary:
      'Get admin dashboard quick actions grouped by left-nav bucket and sorted alphabetically',
  })
  @Get('quick-actions')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  getQuickActions(@User() user: AuthTokenPayload) {
    return this.dashboardService.getQuickActions(user);
  }

  @ApiOperation({
    summary: 'Save current user disabled admin dashboard quick action paths',
  })
  @Put('quick-actions/user')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  saveQuickActionPreferences(
    @User() user: AuthTokenPayload,
    @Body() dto: SaveDashboardQuickActionPreferencesDto,
  ) {
    return this.dashboardService.saveQuickActionPreferences(user, dto);
  }

  @ApiOperation({
    summary: 'Save organization role dashboard default (admin/superadmin only)',
  })
  @Put('layout/org-default')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  saveOrgRoleDefault(
    @User() user: AuthTokenPayload,
    @Body() dto: SaveDashboardLayoutDto,
  ) {
    return this.dashboardService.saveOrgRoleDefault(user, dto);
  }

  @ApiOperation({ summary: 'Reset current user dashboard layout override' })
  @Delete('layout/user')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  resetUserLayout(@User() user: AuthTokenPayload) {
    return this.dashboardService.resetUserLayout(user);
  }

  @ApiOperation({
    summary: 'List admin-portal roles for dashboard layout management',
  })
  @Get('manage/roles')
  @RolesDecorator(Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  listManageRoles(@User() user: AuthTokenPayload) {
    return this.dashboardService.listManageRoles(user);
  }

  @ApiOperation({
    summary: 'List admin-portal users for dashboard layout management',
  })
  @Get('manage/users')
  @RolesDecorator(Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  listManageUsers(@User() user: AuthTokenPayload) {
    return this.dashboardService.listManageUsers(user);
  }

  @ApiOperation({
    summary: 'Get managed dashboard layout for a role or user',
  })
  @Get('manage/layout')
  @RolesDecorator(Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canView')
  getManagedLayout(
    @User() user: AuthTokenPayload,
    @Query() query: GetManagedDashboardLayoutQueryDto,
  ) {
    return this.dashboardService.getManagedLayout(user, query);
  }

  @ApiOperation({ summary: 'Save organization role dashboard default by slug' })
  @Put('manage/layout/role')
  @RolesDecorator(Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canEdit')
  saveManagedRoleLayout(
    @User() user: AuthTokenPayload,
    @Body() dto: SaveManagedRoleDashboardLayoutDto,
  ) {
    return this.dashboardService.saveManagedRoleLayout(user, dto);
  }

  @ApiOperation({ summary: 'Save dashboard layout override for a user' })
  @Put('manage/layout/user')
  @RolesDecorator(Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canEdit')
  saveManagedUserLayout(
    @User() user: AuthTokenPayload,
    @Body() dto: SaveManagedUserDashboardLayoutDto,
  ) {
    return this.dashboardService.saveManagedUserLayout(user, dto);
  }

  @ApiOperation({ summary: 'Reset dashboard layout override for a user' })
  @Delete('manage/layout/user/:userId')
  @RolesDecorator(Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DASHBOARD, 'canEdit')
  resetManagedUserLayout(
    @User() user: AuthTokenPayload,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.dashboardService.resetManagedUserLayout(user, userId);
  }
}
