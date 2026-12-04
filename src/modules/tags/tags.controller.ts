import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { RbacModule, Roles } from '@common/constants';
import { CreateTagDto } from './dto/create-tag.dto';
import { UpdateTagDto } from './dto/update-tag.dto';
import { ReplaceTagAssignmentsDto } from './dto/replace-tag-assignments.dto';
import { paginationOption } from '@common/utils';
import type { CommonPaginationOptionType } from '@common/types';
import { TagsService } from './tags.service';
import { TagSubjectType } from './entities/tag-subject-type.enum';

@Controller('tags')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
export class TagsController {
  constructor(private readonly tagsService: TagsService) {}

  @Get()
  @RequirePermission(
    [
      RbacModule.SETTINGS,
      RbacModule.USERS,
      RbacModule.CARE_COORDINATORS,
      RbacModule.CLIENTS,
      RbacModule.DSP_MANAGEMENT,
    ],
    'canView',
  )
  async list(
    @User() user: AuthTokenPayload,
    @Query() params: CommonPaginationOptionType,
  ) {
    return this.tagsService.list(
      user.org_id as string,
      paginationOption(params),
    );
  }

  @Post()
  @RequirePermission(RbacModule.SETTINGS, 'canCreate')
  async create(@User() user: AuthTokenPayload, @Body() dto: CreateTagDto) {
    return this.tagsService.create(user.org_id as string, dto);
  }

  @Get('assignments/user/:userId')
  @RequirePermission(RbacModule.USERS, 'canView')
  async assignmentsUser(
    @User() user: AuthTokenPayload,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.tagsService.getAssignments(
      user.org_id as string,
      TagSubjectType.USER,
      userId,
    );
  }

  @Get('assignments/role/:roleId')
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  async assignmentsRole(
    @User() user: AuthTokenPayload,
    @Param('roleId', ParseUUIDPipe) roleId: string,
  ) {
    return this.tagsService.getAssignments(
      user.org_id as string,
      TagSubjectType.ROLE,
      roleId,
    );
  }

  @Get('assignments/care-coordinator/:id')
  @RequirePermission(RbacModule.CARE_COORDINATORS, 'canView')
  async assignmentsCc(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tagsService.getAssignments(
      user.org_id as string,
      TagSubjectType.CARE_COORDINATOR,
      id,
    );
  }

  @Get('assignments/patient/:id')
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  async assignmentsPatient(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tagsService.getAssignments(
      user.org_id as string,
      TagSubjectType.PATIENT,
      id,
    );
  }

  @Put('assignments/user/:userId')
  @RequirePermission(RbacModule.USERS, ['canCreate', 'canEdit'])
  async replaceUser(
    @User() user: AuthTokenPayload,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: ReplaceTagAssignmentsDto,
  ) {
    return this.tagsService.replaceAssignments(
      user.org_id as string,
      TagSubjectType.USER,
      userId,
      dto.tagIds ?? [],
    );
  }

  @Put('assignments/role/:roleId')
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  async replaceRole(
    @User() user: AuthTokenPayload,
    @Param('roleId', ParseUUIDPipe) roleId: string,
    @Body() dto: ReplaceTagAssignmentsDto,
  ) {
    return this.tagsService.replaceAssignments(
      user.org_id as string,
      TagSubjectType.ROLE,
      roleId,
      dto.tagIds ?? [],
    );
  }

  @Put('assignments/care-coordinator/:id')
  @RequirePermission(RbacModule.CARE_COORDINATORS, ['canCreate', 'canEdit'])
  async replaceCc(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceTagAssignmentsDto,
  ) {
    return this.tagsService.replaceAssignments(
      user.org_id as string,
      TagSubjectType.CARE_COORDINATOR,
      id,
      dto.tagIds ?? [],
    );
  }

  @Put('assignments/patient/:id')
  @RequirePermission(RbacModule.CLIENTS, ['canCreate', 'canEdit'])
  async replacePatient(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceTagAssignmentsDto,
  ) {
    return this.tagsService.replaceAssignments(
      user.org_id as string,
      TagSubjectType.PATIENT,
      id,
      dto.tagIds ?? [],
    );
  }

  @Get('effective/user/:userId')
  @RequirePermission(RbacModule.USERS, 'canView')
  async effectiveUser(
    @User() user: AuthTokenPayload,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.tagsService.getEffectiveForUser(user.org_id as string, userId);
  }

  @Get(':id/expiration-preview')
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  async expirationPreview(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('expirationDays') expirationDaysRaw?: string,
  ) {
    const trimmed =
      expirationDaysRaw === undefined || expirationDaysRaw === ''
        ? null
        : expirationDaysRaw.trim();
    const newExpirationDays =
      trimmed === null || trimmed === '' ? null : Number.parseInt(trimmed, 10);
    if (
      newExpirationDays !== null &&
      (!Number.isFinite(newExpirationDays) || newExpirationDays < 1)
    ) {
      throw new BadRequestException(
        'expirationDays must be a positive integer or empty for permanent',
      );
    }
    return this.tagsService.previewExpirationChange(
      user.org_id as string,
      id,
      newExpirationDays,
    );
  }

  @Get(':id')
  @RequirePermission(
    [
      RbacModule.SETTINGS,
      RbacModule.USERS,
      RbacModule.CARE_COORDINATORS,
      RbacModule.CLIENTS,
      RbacModule.DSP_MANAGEMENT,
    ],
    'canView',
  )
  async getOne(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tagsService.getOne(user.org_id as string, id);
  }

  @Put(':id')
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  async update(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTagDto,
  ) {
    return this.tagsService.update(user.org_id as string, id, dto);
  }

  @Delete(':id')
  @RequirePermission(RbacModule.SETTINGS, 'canDelete')
  async remove(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tagsService.remove(user.org_id as string, id);
  }
}
