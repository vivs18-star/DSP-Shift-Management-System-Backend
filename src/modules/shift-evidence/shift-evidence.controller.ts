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
import { ShiftEvidenceService } from './shift-evidence.service';
import { CreateShiftEvidenceDto } from './dto/create-shift-evidence.dto';
import { BulkUpsertEvidenceDto } from './dto/bulk-upsert-evidence.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthRequest } from '@common/interface/request.interface';

@ApiTags('Shift Evidence')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('shift-evidence')
export class ShiftEvidenceController {
  constructor(private readonly service: ShiftEvidenceService) {}

  @Post()
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({ summary: 'Create a single shift evidence record.' })
  async create(@Body() body: CreateShiftEvidenceDto, @Req() req: AuthRequest) {
    const row = await this.service.create(body, req.user);
    return successResponse(row, 'Evidence saved.');
  }

  @Post('bulk-upsert')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({ summary: 'Bulk upsert evidence rows (offline sync).' })
  async bulkUpsert(
    @Body() body: BulkUpsertEvidenceDto,
    @Req() req: AuthRequest,
  ) {
    const rows = await this.service.bulkUpsert(body, req.user);
    return successResponse(rows, 'Evidence upserted.');
  }

  @Get()
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.FAMILY,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({ summary: 'List evidence for a shift.' })
  async list(@Query('shiftId') shiftId: string, @Req() req: AuthRequest) {
    const rows = await this.service.listForShift(shiftId, req.user);
    return successResponse(rows);
  }
}
