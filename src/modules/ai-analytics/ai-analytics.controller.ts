import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import type { AuthTokenPayload } from '@common/types';
import { AiAnalyticsService } from './ai-analytics.service';
import {
  AiAnalyticsChatRequestDto,
  AiAnalyticsToolInvokeDto,
} from './dto/chat.dto';
import {
  AiAnalyticsToolsGuard,
  assertAnalyticsToolsCapability,
} from './guards/ai-analytics-tools.guard';
import type { AiServerPrincipal } from './ai-analytics-principal.service';

type DualAuthRequest = {
  serviceOrgId?: string;
  aiAnalyticsAuthMode?: 'service' | 'jwt';
  aiPrincipal?: AiServerPrincipal;
  user?: AuthTokenPayload;
};

@ApiTags('AI Analytics')
@Controller('ai-analytics')
export class AiAnalyticsController {
  constructor(private readonly aiAnalyticsService: AiAnalyticsService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Get('summary')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ANALYTICS, 'canView')
  getSummary(@User() user: AuthTokenPayload) {
    return this.aiAnalyticsService.getSummary(user.org_id as string);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Post('chat')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ANALYTICS, 'canView')
  chat(@User() user: AuthTokenPayload, @Body() dto: AiAnalyticsChatRequestDto) {
    return this.aiAnalyticsService.chat(
      user.org_id as string,
      user.id as string,
      dto,
      user.role,
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Get('session')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ANALYTICS, 'canView')
  getSession(
    @User() user: AuthTokenPayload,
    @Query('conversation_id') conversationId?: string,
  ) {
    return this.aiAnalyticsService.getSession(
      user.org_id as string,
      user.id as string,
      conversationId,
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Delete('session')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ANALYTICS, 'canView')
  clearSession(@User() user: AuthTokenPayload) {
    return this.aiAnalyticsService.clearSession(
      user.org_id as string,
      user.id as string,
    );
  }

  @UseGuards(AiAnalyticsToolsGuard)
  @Post('tools/invoke')
  @RequirePermission(RbacModule.AI_ANALYTICS, 'canView')
  invokeTool(
    @Req() req: DualAuthRequest,
    @Body() dto: AiAnalyticsToolInvokeDto,
  ) {
    assertAnalyticsToolsCapability(req);
    const orgId =
      req.aiAnalyticsAuthMode === 'service'
        ? (req.serviceOrgId as string)
        : (req.user?.org_id as string);
    return this.aiAnalyticsService.invokeTool(orgId, dto.tool, dto.args);
  }

  @UseGuards(AiAnalyticsToolsGuard)
  @Get('tools')
  @RequirePermission(RbacModule.AI_ANALYTICS, 'canView')
  listTools(@Req() req: DualAuthRequest) {
    assertAnalyticsToolsCapability(req);
    return this.aiAnalyticsService.listTools();
  }
}
