import { Controller, Get, Query, UseGuards, Req, Param } from '@nestjs/common';
import {
  AuditLogsService,
  type AuditLogsListQuery,
} from './audit-logs.service';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import type { AuthRequest } from '@common/interface/request.interface';
import { requireOrgId } from '@common/tenant/org-context';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Get()
  @RequirePermission(RbacModule.AUDIT_LOGS, 'canView')
  findAll(@Req() req: AuthRequest, @Query() query: AuditLogsListQuery) {
    return this.auditLogsService.findAll(requireOrgId(req.user), query);
  }

  @Get(':id')
  @RequirePermission(RbacModule.AUDIT_LOGS, 'canView')
  findOne(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.auditLogsService.findOne(requireOrgId(req.user), id);
  }
}
