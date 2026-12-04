import {
  Body,
  Controller,
  Get,
  Patch,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { ActionItemService } from './action-item.service';
import { ListActionItemsDto } from './dto/list-action-items.dto';
import { CompleteTaskDto } from './dto/complete-task.dto';
import { VerifyTaskDto } from './dto/verify-task.dto';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('action-items')
export class ActionItemController {
  constructor(private readonly actionItemService: ActionItemService) {}

  /** Dashboard My Actions + Action Center. Requires ACTION_CENTER canView in the role matrix. */
  @Get()
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.ACTION_CENTER, 'canView')
  findAll(
    @User() user: AuthTokenPayload,
    @Query() filters: ListActionItemsDto,
  ) {
    return this.actionItemService.findAll(user.org_id as string, filters, user);
  }

  @Get(':id/history')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.ACTION_CENTER, 'canView')
  getStatusHistory(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.actionItemService.getStatusHistory(id, user.org_id as string);
  }

  @Get(':id')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.ACTION_CENTER, 'canView')
  findOne(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.actionItemService.findOne(id, user.org_id as string, user);
  }

  @Patch(':id/acknowledge')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ACTION_CENTER, 'canEdit')
  acknowledge(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.actionItemService.acknowledge(id, user.id as string);
  }

  @Patch(':id/complete')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.ACTION_CENTER, 'canEdit')
  complete(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.actionItemService.complete(id, user.id as string);
  }

  @Patch(':id/start-care-plan-renewal')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.ACTION_CENTER, 'canEdit')
  startCarePlanRenewal(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.actionItemService.markCarePlanRenewalInProgress(
      id,
      user.org_id as string,
      user.id as string,
    );
  }

  // ── DSP Task Lifecycle Endpoints ─────────────────────────────────

  @Patch(':id/start-task')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.ACTION_CENTER, 'canEdit')
  startTask(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.actionItemService.startTask(id, user);
  }

  @Patch(':id/complete-task')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.ACTION_CENTER, 'canEdit')
  completeTask(
    @Param('id') id: string,
    @Body() dto: CompleteTaskDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.actionItemService.completeTask(id, dto, user);
  }

  @Patch(':id/verify')
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.CARE_COORDINATOR)
  @RequirePermission(RbacModule.ACTION_CENTER, 'canEdit')
  verifyTask(
    @Param('id') id: string,
    @Body() dto: VerifyTaskDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.actionItemService.verifyTask(id, dto, user);
  }

  @Patch(':id/reopen')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.ACTION_CENTER, 'canEdit')
  reopenTask(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.actionItemService.reopenTask(id, user);
  }
}
