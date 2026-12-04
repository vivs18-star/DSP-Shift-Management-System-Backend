import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import {
  AcknowledgeReminderDto,
  CreateReminderDto,
  DueRemindersQueryDto,
  UpdateReminderDto,
} from './dto/reminder.dto';
import { RemindersService } from './reminders.service';

@Controller('reminders')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class RemindersController {
  constructor(private readonly remindersService: RemindersService) {}

  @Get()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  findAll(@User() user: AuthTokenPayload) {
    return this.remindersService.findAll(user.org_id as string);
  }

  @Post()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canCreate')
  create(@User() user: AuthTokenPayload, @Body() dto: CreateReminderDto) {
    return this.remindersService.create(
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Patch(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  update(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateReminderDto,
  ) {
    return this.remindersService.update(
      id,
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Delete(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canDelete')
  remove(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.remindersService.remove(
      id,
      user.org_id as string,
      user.id as string,
    );
  }

  @Get('due')
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canView')
  getDueReminders(
    @User() user: AuthTokenPayload,
    @Query() query: DueRemindersQueryDto,
  ) {
    return this.remindersService.getDueReminders(user, query);
  }

  @Post('acknowledge')
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canEdit')
  acknowledge(
    @User() user: AuthTokenPayload,
    @Body() dto: AcknowledgeReminderDto,
  ) {
    return this.remindersService.acknowledge(user, dto);
  }
}
