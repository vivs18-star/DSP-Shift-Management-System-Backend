import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ShiftBehaviorReportService } from './shift-behavior-report.service';
import { CreateShiftBehaviorReportDto } from './dto/create-shift-behavior-report.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthRequest } from '@common/interface/request.interface';

@ApiTags('Shift Behavior Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('shift-behavior-reports')
export class ShiftBehaviorReportController {
  constructor(private readonly service: ShiftBehaviorReportService) {}

  @Post()
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({
    summary:
      'Report new client behavior during a shift. Creates an admin alert.',
  })
  async create(
    @Body() body: CreateShiftBehaviorReportDto,
    @Req() req: AuthRequest,
  ) {
    const result = await this.service.create(body, req.user);
    return successResponse(result, 'Behavior report submitted. Thank you.');
  }

  @Get()
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({
    summary: 'List new-behavior reports submitted for a shift.',
  })
  async list(@Query('shiftId') shiftId: string, @Req() req: AuthRequest) {
    const rows = await this.service.listForShift(shiftId, req.user);
    return successResponse(rows);
  }
}
