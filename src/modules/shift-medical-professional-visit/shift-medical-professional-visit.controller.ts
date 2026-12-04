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
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthRequest } from '@common/interface/request.interface';
import { ShiftMedicalProfessionalVisitService } from './shift-medical-professional-visit.service';
import { CreateShiftMedicalProfessionalVisitDto } from './dto/create-shift-medical-professional-visit.dto';
import { BulkUpsertShiftMedicalProfessionalVisitDto } from './dto/bulk-upsert-shift-medical-professional-visit.dto';

@ApiTags('Shift Medical Professional Visits')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('shift-medical-professional-visits')
export class ShiftMedicalProfessionalVisitController {
  constructor(private readonly service: ShiftMedicalProfessionalVisitService) {}

  @Post()
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({ summary: 'Create a medical professional visit for a shift.' })
  async create(
    @Body() body: CreateShiftMedicalProfessionalVisitDto,
    @Req() req: AuthRequest,
  ) {
    const row = await this.service.create(body, req.user);
    return successResponse(row, 'Medical professional visit saved.');
  }

  @Post('bulk-upsert')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  @ApiOperation({
    summary: 'Bulk upsert medical professional visits (offline sync).',
  })
  async bulkUpsert(
    @Body() body: BulkUpsertShiftMedicalProfessionalVisitDto,
    @Req() req: AuthRequest,
  ) {
    const rows = await this.service.bulkUpsert(body, req.user);
    return successResponse(rows, 'Medical professional visits upserted.');
  }

  @Get()
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  @ApiOperation({ summary: 'List medical professional visits for a shift.' })
  async list(@Query('shiftId') shiftId: string, @Req() req: AuthRequest) {
    const rows = await this.service.listForShift(shiftId, req.user);
    return successResponse(rows);
  }
}
