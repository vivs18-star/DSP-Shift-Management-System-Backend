import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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
import { HumanReviewService } from './human-review.service';
import { HumanReviewAction } from './entities/human-review-item.entity';
import {
  AssignHumanReviewItemDto,
  BulkHumanReviewDecisionDto,
  CreateHumanReviewItemDto,
  HumanReviewNoteDto,
  ListHumanReviewItemsDto,
} from './dto/human-review.dto';

/** Reviewer roles. Custom roles pass via ADMIN and are gated by the RBAC matrix. */
const REVIEWER_ROLES = [
  Roles.SUPERADMIN,
  Roles.ADMIN,
  Roles.CARE_COORDINATOR,
] as const;

@ApiTags('Human Review Queue')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(...REVIEWER_ROLES)
@Controller('human-review')
export class HumanReviewController {
  constructor(private readonly humanReviewService: HumanReviewService) {}

  @Get()
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canView')
  findAll(
    @User() user: AuthTokenPayload,
    @Query() filters: ListHumanReviewItemsDto,
  ) {
    return this.humanReviewService.findAll(
      this.humanReviewService.actorFromUser(user),
      filters,
    );
  }

  @Get('stats')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canView')
  getStats(@User() user: AuthTokenPayload) {
    return this.humanReviewService.getStats(
      this.humanReviewService.actorFromUser(user),
    );
  }

  @Post('bulk/approve')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canEdit')
  bulkApprove(
    @User() user: AuthTokenPayload,
    @Body() dto: BulkHumanReviewDecisionDto,
  ) {
    return this.humanReviewService.bulkDecide(
      this.humanReviewService.actorFromUser(user),
      dto.ids,
      HumanReviewAction.APPROVED,
      dto.note,
    );
  }

  @Post('bulk/reject')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canEdit')
  bulkReject(
    @User() user: AuthTokenPayload,
    @Body() dto: BulkHumanReviewDecisionDto,
  ) {
    return this.humanReviewService.bulkDecide(
      this.humanReviewService.actorFromUser(user),
      dto.ids,
      HumanReviewAction.REJECTED,
      dto.note,
    );
  }

  @Get(':id')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canView')
  findOne(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.humanReviewService.findOne(
      this.humanReviewService.actorFromUser(user),
      id,
    );
  }

  @Post()
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canCreate')
  create(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateHumanReviewItemDto,
  ) {
    return this.humanReviewService.create(
      this.humanReviewService.actorFromUser(user),
      dto,
    );
  }

  @Patch(':id/assign')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canEdit')
  assign(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignHumanReviewItemDto,
  ) {
    return this.humanReviewService.assign(
      this.humanReviewService.actorFromUser(user),
      id,
      dto,
    );
  }

  @Patch(':id/start')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canEdit')
  start(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.humanReviewService.start(
      this.humanReviewService.actorFromUser(user),
      id,
    );
  }

  @Patch(':id/escalate')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canEdit')
  escalate(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HumanReviewNoteDto,
  ) {
    return this.humanReviewService.escalate(
      this.humanReviewService.actorFromUser(user),
      id,
      dto.note,
    );
  }

  @Patch(':id/approve')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canEdit')
  approve(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HumanReviewNoteDto,
  ) {
    return this.humanReviewService.approve(
      this.humanReviewService.actorFromUser(user),
      id,
      dto.note,
    );
  }

  @Patch(':id/reject')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canEdit')
  reject(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HumanReviewNoteDto,
  ) {
    return this.humanReviewService.reject(
      this.humanReviewService.actorFromUser(user),
      id,
      dto.note,
    );
  }

  @Patch(':id/cancel')
  @RequirePermission(RbacModule.HUMAN_REVIEW, 'canDelete')
  cancel(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HumanReviewNoteDto,
  ) {
    return this.humanReviewService.cancel(
      this.humanReviewService.actorFromUser(user),
      id,
      dto.note,
    );
  }
}
