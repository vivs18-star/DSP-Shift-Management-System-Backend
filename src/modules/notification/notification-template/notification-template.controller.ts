import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { User } from '@common/decorators';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { RbacModule, Roles } from '@common/constants';
import { paginationOption } from '@common/utils';
import type {
  AuthTokenPayload,
  CommonPaginationOptionType,
} from '@common/types';
import {
  CreateNotificationTemplateDto,
  UpdateNotificationTemplateDto,
  UpdateNotificationTemplateStatusDto,
} from './dto/notification-template.dto';
import {
  NotificationBuilderOptionsQueryDto,
  UpsertNotificationTemplateAvailabilityDto,
} from './dto/notification-template-availability.dto';
import { NotificationTemplateService } from './notification-template.service';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('notification-templates')
export class NotificationTemplateController {
  constructor(private readonly templateService: NotificationTemplateService) {}

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  @Get()
  findAll(
    @User() user: AuthTokenPayload,
    @Query() query: CommonPaginationOptionType,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.findAll(user.org_id, paginationOption(query));
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  @Get('catalog')
  getCatalog(@User() user: AuthTokenPayload) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.getCatalog();
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORKFLOWS, 'canView')
  @Get('builder-options')
  findBuilderOptions(
    @User() user: AuthTokenPayload,
    @Query() query: NotificationBuilderOptionsQueryDto,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.findBuilderOptions(user.org_id, query);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  @Get('availability/list')
  findAvailability(@User() user: AuthTokenPayload) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.findAvailability(user.org_id);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  @Put('availability')
  upsertAvailability(
    @User() user: AuthTokenPayload,
    @Body() dto: UpsertNotificationTemplateAvailabilityDto,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.upsertAvailability(dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  @Get(':id')
  findOne(@User() user: AuthTokenPayload, @Param('id') id: string) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.findOne(id, user.org_id);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canCreate')
  @Post()
  create(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateNotificationTemplateDto,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.create(dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  @Put(':id')
  update(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateNotificationTemplateDto,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.update(id, dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  @Put(':id/status')
  updateStatus(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateNotificationTemplateStatusDto,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.updateStatus(id, dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canDelete')
  @Delete(':id')
  remove(@User() user: AuthTokenPayload, @Param('id') id: string) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.templateService.remove(id, user);
  }
}
