import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '@common/constants';
import { User } from '@common/decorators';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import {
  LlmUsageQueryDto,
  LlmUsageRecordsQueryDto,
} from './dto/llm-usage-query.dto';
import { LlmUsageService } from './llm-usage.service';

/**
 * SUPERADMIN-only reporting over `llm_usage_records`. Super admins report on
 * their own organization by default and may pass `orgId` to inspect another.
 */
@ApiTags('LLM Usage')
@ApiBearerAuth()
@ApiForbiddenResponse({ description: 'Caller is not a SUPERADMIN' })
@ApiBadRequestResponse({
  description:
    'Invalid filters, a range over 92 days, or an end date in the future',
})
@Controller('llm-usage')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LlmUsageController {
  constructor(private readonly llmUsageService: LlmUsageService) {}

  private resolveOrgId(
    user: AuthTokenPayload,
    query: LlmUsageQueryDto,
  ): string {
    return query.orgId ?? (user.org_id as string);
  }

  @Get('dashboard')
  @RolesDecorator(Roles.SUPERADMIN)
  @ApiOperation({
    summary:
      'LLM usage KPIs, daily timeseries, feature/user/model breakdowns and reliability',
  })
  @ApiOkResponse({ description: 'LLM usage dashboard generated' })
  async getDashboard(
    @User() user: AuthTokenPayload,
    @Query() query: LlmUsageQueryDto,
  ) {
    const data = await this.llmUsageService.getDashboard(
      this.resolveOrgId(user, query),
      query,
    );
    return successResponse(data, 'LLM usage dashboard generated');
  }

  @Get('records')
  @RolesDecorator(Roles.SUPERADMIN)
  @ApiOperation({ summary: 'Paginated raw LLM usage records' })
  @ApiOkResponse({ description: 'LLM usage records retrieved' })
  async getRecords(
    @User() user: AuthTokenPayload,
    @Query() query: LlmUsageRecordsQueryDto,
  ) {
    const data = await this.llmUsageService.getRecords(
      this.resolveOrgId(user, query),
      query,
    );
    return successResponse(data, 'LLM usage records retrieved');
  }

  @Get('filter-options')
  @RolesDecorator(Roles.SUPERADMIN)
  @ApiOperation({
    summary: 'Distinct features, models, statuses and users in the range',
  })
  @ApiOkResponse({ description: 'LLM usage filter options retrieved' })
  async getFilterOptions(
    @User() user: AuthTokenPayload,
    @Query() query: LlmUsageQueryDto,
  ) {
    const data = await this.llmUsageService.getFilterOptions(
      this.resolveOrgId(user, query),
      query,
    );
    return successResponse(data, 'LLM usage filter options retrieved');
  }
}
