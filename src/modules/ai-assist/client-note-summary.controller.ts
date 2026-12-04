import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import type { AuthTokenPayload } from '@common/types';
import { ClientNoteSummaryService } from './client-note-summary.service';
import {
  ClientNoteSummaryDto,
  ClientNoteSummaryWithSourcesDto,
} from './dto/client-note-summary.dto';

@ApiTags('AI Assist')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('ai-assist/client-note-summary')
export class ClientNoteSummaryController {
  constructor(
    private readonly clientNoteSummaryService: ClientNoteSummaryService,
  ) {}

  @Post('notes')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  summarizeNotes(
    @Body() dto: ClientNoteSummaryWithSourcesDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.clientNoteSummaryService.summarizeWithSources(
      dto,
      user.org_id as string,
      user.id as string,
    );
  }

  @Post('shifts')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  summarizeShifts(
    @Body() dto: ClientNoteSummaryDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.clientNoteSummaryService.summarize(
      dto,
      'shift_notes',
      user.org_id as string,
      user.id as string,
    );
  }

  @Post('goals')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  summarizeGoals(
    @Body() dto: ClientNoteSummaryDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.clientNoteSummaryService.summarize(
      dto,
      'goal_comments',
      user.org_id as string,
      user.id as string,
    );
  }
}
