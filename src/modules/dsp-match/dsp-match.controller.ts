import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { User } from '@common/decorators';
import { Roles, RbacModule } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { requireOrgId } from '@common/tenant/org-context';
import { DspMatchService } from './dsp-match.service';
import { SearchDspMatchDto } from './dto/search-dsp-match.dto';

@ApiTags('DSP Match')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
@Controller('dsp-match')
export class DspMatchController {
  constructor(private readonly dspMatchService: DspMatchService) {}

  @Post('search')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canView')
  @ApiOperation({
    summary:
      'Match DSPs and potential DSP applications to an address (normal or emergency)',
  })
  search(@User() user: AuthTokenPayload, @Body() dto: SearchDspMatchDto) {
    return this.dspMatchService.search(requireOrgId(user), dto);
  }
}
