import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Put,
  UseGuards,
  ParseUUIDPipe,
  Req,
} from '@nestjs/common';
import { RolesService } from './roles.service';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpsertPermissionsDto } from './dto/upsert-permissions.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { SystemAdminGuard } from '@common/guards/system-admin.guard';
import { CreateNotificationEmailDto } from './dto/create-notification-email.dto';
import { UpdateNotificationEmailDto } from './dto/update-notification-email.dto';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { RolePermissionReportScheduler } from './role-permission-report.scheduler';

@ApiTags('Roles')
@ApiBearerAuth()
@Controller('roles')
@UseGuards(JwtAuthGuard, SystemAdminGuard)
export class RolesController {
  constructor(
    private readonly rolesService: RolesService,
    private readonly reportScheduler: RolePermissionReportScheduler,
  ) {}

  // =================== ROLE NOTIFICATION EMAILS CRUD ===================

  @Get('notification-emails')
  @ApiOperation({
    summary: 'List all role notification emails (SuperAdmin only)',
  })
  findAllNotificationEmails() {
    return this.rolesService.findAllNotificationEmails();
  }

  @Post('notification-emails')
  @ApiOperation({
    summary: 'Create a new role notification email (SuperAdmin only)',
  })
  createNotificationEmail(@Body() dto: CreateNotificationEmailDto) {
    return this.rolesService.createNotificationEmail(dto);
  }

  @Patch('notification-emails/:id')
  @ApiOperation({
    summary: 'Update a role notification email (SuperAdmin only)',
  })
  updateNotificationEmail(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNotificationEmailDto,
  ) {
    return this.rolesService.updateNotificationEmail(id, dto);
  }

  @Delete('notification-emails/:id')
  @ApiOperation({
    summary: 'Delete a role notification email (SuperAdmin only)',
  })
  removeNotificationEmail(@Param('id', ParseUUIDPipe) id: string) {
    return this.rolesService.removeNotificationEmail(id);
  }

  // =================== ROLE CRUD ===================

  @Get()
  @ApiOperation({ summary: 'List all roles with permissions' })
  findAll() {
    return this.rolesService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a role by ID' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.rolesService.findOne(id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new role' })
  create(@Body() createRoleDto: CreateRoleDto) {
    return this.rolesService.create(createRoleDto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a role name' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateRoleDto: UpdateRoleDto,
    @Req() req: any,
  ) {
    return this.rolesService.update(id, updateRoleDto, req.user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a non-system role' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.rolesService.remove(id);
  }

  // =================== PERMISSIONS ===================

  @Get(':id/permissions')
  @ApiOperation({ summary: 'Get permissions for a role' })
  getPermissions(@Param('id', ParseUUIDPipe) id: string) {
    return this.rolesService.getPermissions(id);
  }

  @Put(':id/permissions')
  @ApiOperation({ summary: 'Update permissions for a role' })
  upsertPermissions(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpsertPermissionsDto,
    @Req() req: any,
  ) {
    return this.rolesService.upsertPermissions(id, dto, req.user);
  }

  @Post('trigger-weekly-report')
  @ApiOperation({
    summary: 'Manually trigger weekly role permission changes report',
  })
  async triggerWeeklyReport() {
    const success = await this.reportScheduler.generateAndSendWeeklyReport();
    return {
      success,
      message: success
        ? 'Weekly report compiled and sent successfully'
        : 'Weekly report execution skipped or failed (check audit logs/recipients config)',
    };
  }
}
