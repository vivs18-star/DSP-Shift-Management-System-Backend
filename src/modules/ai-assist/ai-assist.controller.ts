import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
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
import { AiAssistService } from './ai-assist.service';
import { ListAiActivityDto } from './dto/list-activity.dto';
import { ListAiQueueDto } from './dto/list-queue.dto';
import {
  AssignSuggestionDto,
  BatchGenerateDto,
  DismissIncidentDto,
  EditAcceptSuggestionDto,
  RejectSuggestionDto,
} from './dto/review-action.dto';

@ApiTags('AI Assist')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('ai-assist')
export class AiAssistController {
  constructor(private readonly aiAssistService: AiAssistService) {}

  @Get('health')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  getHealth() {
    return this.aiAssistService.getHealth();
  }

  @Get('stats')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  getStats(@User() user: AuthTokenPayload) {
    return this.aiAssistService.getStats(user.org_id as string);
  }

  @Get('activity')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  getActivity(@User() user: AuthTokenPayload, @Query() dto: ListAiActivityDto) {
    return this.aiAssistService.findActivity(user.org_id as string, dto);
  }

  @Get('queue')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  getQueue(@User() user: AuthTokenPayload, @Query() dto: ListAiQueueDto) {
    return this.aiAssistService.findQueue(user.org_id as string, dto);
  }

  @Get('suggestions/:id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  getSuggestionDetail(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.aiAssistService.findOneDetail(id, user.org_id as string);
  }

  @Post('shifts/:visitId/generate')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canCreate')
  generateForShift(
    @Param('visitId') visitId: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.aiAssistService.generateForShift(
      visitId,
      user.org_id as string,
      user.id,
    );
  }

  @Post('shifts/batch-generate')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canCreate')
  batchGenerate(@Body() dto: BatchGenerateDto, @User() user: AuthTokenPayload) {
    return this.aiAssistService.batchGenerate(
      dto.visitIds,
      user.org_id as string,
      user.id,
    );
  }

  @Patch('suggestions/:id/accept')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canEdit')
  accept(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.aiAssistService.acceptSuggestion(
      id,
      user.org_id as string,
      user.id as string,
    );
  }

  @Patch('suggestions/:id/edit-accept')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canEdit')
  editAccept(
    @Param('id') id: string,
    @Body() dto: EditAcceptSuggestionDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.aiAssistService.editAcceptSuggestion(
      id,
      user.org_id as string,
      user.id as string,
      dto.editedText,
    );
  }

  @Patch('suggestions/:id/reject')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canEdit')
  reject(
    @Param('id') id: string,
    @Body() dto: RejectSuggestionDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.aiAssistService.rejectSuggestion(
      id,
      user.org_id as string,
      user.id as string,
      dto.reason,
    );
  }

  @Patch('incidents/:id/acknowledge')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canEdit')
  acknowledgeIncident(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.aiAssistService.acknowledgeIncident(
      id,
      user.org_id as string,
      user.id as string,
    );
  }

  @Patch('incidents/:id/review')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canEdit')
  reviewIncident(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.aiAssistService.reviewIncident(
      id,
      user.org_id as string,
      user.id as string,
    );
  }

  @Patch('incidents/:id/dismiss')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canEdit')
  dismissIncident(
    @Param('id') id: string,
    @Body() dto: DismissIncidentDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.aiAssistService.dismissIncident(
      id,
      user.org_id as string,
      user.id as string,
      dto.reason,
    );
  }

  @Patch('suggestions/:id/escalate')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canEdit')
  escalate(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.aiAssistService.escalateSuggestion(
      id,
      user.org_id as string,
      user.id as string,
    );
  }

  @Patch('suggestions/:id/assign')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canEdit')
  assign(
    @Param('id') id: string,
    @Body() dto: AssignSuggestionDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.aiAssistService.assignSuggestion(
      id,
      user.org_id as string,
      user.id as string,
      dto.assigneeUserId,
    );
  }

  @Get('assignees')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.AI_ASSIST, 'canView')
  getAssignees(@User() user: AuthTokenPayload) {
    return this.aiAssistService.getAssignees(user.org_id as string);
  }
}
