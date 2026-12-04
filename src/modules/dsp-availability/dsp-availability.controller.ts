import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RbacModule, Roles } from '@common/constants';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import type { AuthTokenPayload } from '@common/types';
import { requireOrgId } from '@common/tenant/org-context';
import { successResponse } from '@common/utils';
import { UpsertDspAvailabilityDto } from './dto/dsp-availability.dto';
import { DspAvailabilityService } from './dsp-availability.service';

@ApiTags('DSP Availability')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(
  Roles.ADMIN,
  Roles.CARE_COORDINATOR,
  Roles.SUPERADMIN,
  Roles.DSP,
)
@Controller('dsp-availability')
export class DspAvailabilityController {
  constructor(
    private readonly dspAvailabilityService: DspAvailabilityService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create or update DSP availability' })
  @RequirePermission(RbacModule.DSP_AVAILABILITY, 'canCreate')
  async upsert(
    @Body() dto: UpsertDspAvailabilityDto,
    @User() user: AuthTokenPayload,
  ) {
    const data = await this.dspAvailabilityService.upsert(dto, user);
    return successResponse(data, 'Availability saved');
  }

  @Get('configured-dsp-ids')
  @ApiOperation({ summary: 'List DSP ids with active availability configured' })
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canView')
  async configuredDspIds(@User() user: AuthTokenPayload) {
    const data = await this.dspAvailabilityService.getConfiguredDspIds(
      requireOrgId(user),
    );
    return successResponse(data);
  }

  @Get('by-dsp/:dspId')
  @ApiOperation({ summary: 'Get DSP availability by DSP id' })
  @RequirePermission(RbacModule.DSP_AVAILABILITY, 'canView')
  async findByDsp(
    @Param('dspId') dspId: string,
    @User() user: AuthTokenPayload,
  ) {
    const data = await this.dspAvailabilityService.findByDspId(dspId, user);
    return successResponse(data);
  }
}
