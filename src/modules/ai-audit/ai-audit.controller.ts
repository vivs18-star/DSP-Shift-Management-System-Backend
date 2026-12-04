import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RbacModule, Roles } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import { AiAuditService } from './ai-audit.service';
import {
  AiAuditTrendQueryDto,
  ListAiAuditRunsDto,
  TriggerAiAuditDto,
} from './dto/ai-audit.dto';

@ApiTags('AI Audit')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('ai-audit')
export class AiAuditController {
  constructor(private readonly auditService: AiAuditService) {}

  @Get('runs')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  async listRuns(
    @User() user: AuthTokenPayload,
    @Query() query: ListAiAuditRunsDto,
  ) {
    const data = await this.auditService.listRuns(user.org_id as string, query);
    return successResponse(data, 'AI audit runs retrieved');
  }

  @Get('trend')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  async getTrend(
    @User() user: AuthTokenPayload,
    @Query() query: AiAuditTrendQueryDto,
  ) {
    const data = await this.auditService.getTrend(user.org_id as string, query);
    return successResponse(data, 'AI audit trend retrieved');
  }

  @Get('runs/:id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  async getRun(
    @User() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const data = await this.auditService.getRun(user.org_id as string, id);
    return successResponse(data, 'AI audit run retrieved');
  }

  @Post('runs')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canCreate')
  async triggerRun(
    @User() user: AuthTokenPayload,
    @Body() dto: TriggerAiAuditDto,
  ) {
    const { run, executed } = await this.auditService.triggerManualAudit(
      user.org_id as string,
      user.id ?? null,
      dto,
    );
    return successResponse(
      { ...run, executed },
      executed
        ? 'AI audit run completed'
        : 'This period was already audited; returning the existing run',
    );
  }
}
