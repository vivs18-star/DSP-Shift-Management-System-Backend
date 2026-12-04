import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthRequest } from '@common/interface/request.interface';
import { CreateShiftEmergencyReportDto } from './dto/create-shift-emergency-report.dto';
import { ShiftEmergencyReportService } from './shift-emergency-report.service';

@ApiTags('Shift Emergency Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('shift-emergency-reports')
export class ShiftEmergencyReportController {
  constructor(private readonly service: ShiftEmergencyReportService) {}

  @Post()
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({
    summary:
      'Activate Emergency during a shift: match approved plan, notify staff, log event.',
  })
  async create(
    @Body() body: CreateShiftEmergencyReportDto,
    @Req() req: AuthRequest,
  ) {
    const result = await this.service.create(body, req.user);
    return successResponse(result, 'Emergency activation recorded.');
  }
}
