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
import { ShiftIncidentService } from './shift-incident.service';
import { CreateShiftIncidentDto } from './dto/create-shift-incident.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthRequest } from '@common/interface/request.interface';

@ApiTags('Shift Incidents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('shift-incidents')
export class ShiftIncidentController {
  constructor(private readonly service: ShiftIncidentService) {}

  @Post()
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({
    summary: 'Report an incident during a shift. Uncapped per shift.',
    description:
      'Offline capture: send a device-generated `clientRequestId` and `clientCapturedAt`. Re-sending the same `clientRequestId` returns the original report with `deduplicated: true` and raises no second alert. `syncStatus: "synced"` tells the device it can clear the queued item.',
  })
  async create(@Body() body: CreateShiftIncidentDto, @Req() req: AuthRequest) {
    const { incident, deduplicated } = await this.service.createWithReceipt(
      body,
      req.user,
    );
    return successResponse(
      { ...incident, syncStatus: 'synced' as const, deduplicated },
      deduplicated
        ? 'Incident was already reported.'
        : 'Incident reported. Thank you.',
    );
  }

  @Get()
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({ summary: 'List reported incidents for a shift.' })
  async list(@Query('shiftId') shiftId: string, @Req() req: AuthRequest) {
    const rows = await this.service.listForShift(shiftId, req.user);
    return successResponse(rows);
  }
}
