import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import { GroupService } from './group.service';
import { CreateGroupDto } from './dto/create-group.dto';
import { UpdateGroupDto } from './dto/update-group.dto';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { Roles, RbacModule } from '@common/constants';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { paginationOption } from '@common/utils';
import type {
  AuthTokenPayload,
  CommonPaginationOptionType,
} from '@common/types';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('group')
export class GroupController {
  constructor(private readonly groupService: GroupService) {}

  // ==================== Create ====================
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.GROUPS, 'canCreate')
  @Post()
  create(
    @User() user: AuthTokenPayload,
    @Body() createGroupDto: CreateGroupDto,
  ) {
    if (!user.org_id) {
      throw new UnauthorizedException('Invalid session');
    }
    return this.groupService.create(createGroupDto, user);
  }

  // ==================== Read ====================
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.GROUPS, 'canView')
  @Get()
  findAll(
    @User() user: AuthTokenPayload,
    @Query() params: CommonPaginationOptionType,
  ) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.groupService.findAll(user, paginationOption(params));
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.GROUPS, 'canView')
  @Get(':id')
  findOne(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.groupService.findOne(id, user.org_id);
  }

  // ==================== Update ====================
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.GROUPS, 'canEdit')
  @Put(':id')
  update(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() updateGroupDto: UpdateGroupDto,
  ) {
    return this.groupService.update(id, updateGroupDto, user);
  }

  // ==================== Delete ====================
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.GROUPS, 'canDelete')
  @Delete(':id')
  remove(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.groupService.remove(id, user);
  }
}
