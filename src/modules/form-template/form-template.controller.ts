import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseIntPipe,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { FormTemplateService } from './form-template.service';
import { CreateFormTemplateDto } from './dto/create-form-template.dto';
import { UpdateFormTemplateDto } from './dto/update-form-template.dto';
import { UpdateVersionDto } from './dto/update-version.dto';
import { PublishVersionDto } from './dto/publish-version.dto';
import { ListFormTemplatesDto } from './dto/list-form-templates.dto';
import {
  MoveFormTemplateDto,
  BulkMoveFormTemplateDto,
} from './dto/move-form-template.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';

@Controller('form-template')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FormTemplateController {
  constructor(private readonly formTemplateService: FormTemplateService) {}

  @Get('my-forms')
  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.FORMS, 'canView')
  findMyForms(@User() user: AuthTokenPayload) {
    return this.formTemplateService.findPublishedForUser(
      user.org_id as string,
      user.id as string,
      user.role_id as string,
      user.role,
    );
  }

  @Get()
  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.FORM_BUILDER, 'canView')
  findAll(
    @User() user: AuthTokenPayload,
    @Query() query: ListFormTemplatesDto,
  ) {
    return this.formTemplateService.findAll(user.org_id as string, query, {
      id: user.id as string,
      role: user.role,
      roleId: user.role_id,
    });
  }

  @Get('care-plans')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canView')
  getPublishedCarePlans(
    @User() user: AuthTokenPayload,
    @Query('clientId', ParseUUIDPipe) clientId: string,
  ) {
    return this.formTemplateService.findPublishedCarePlansForClient(
      user.org_id as string,
      clientId,
    );
  }

  @Get('emergency-plans')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canView')
  getPublishedEmergencyPlans(@User() user: AuthTokenPayload) {
    return this.formTemplateService.findPublishedEmergencyPlanTemplates(
      user.org_id as string,
    );
  }

  @Get(':id/versions/:version/snapshot')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canView')
  getVersionSnapshot(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.formTemplateService.getVersionSnapshot(
      user.org_id as string,
      id,
      version,
    );
  }

  @Get(':id/versions/:version')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canView')
  getVersion(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.formTemplateService.getVersion(
      user.org_id as string,
      id,
      version,
    );
  }

  @Get(':id/versions')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canView')
  getVersions(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.formTemplateService.getVersions(user.org_id as string, id);
  }

  @Get(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canView')
  findOne(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.formTemplateService.findOne(user.org_id as string, id);
  }

  @Post()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canCreate')
  create(@User() user: AuthTokenPayload, @Body() dto: CreateFormTemplateDto) {
    return this.formTemplateService.create(
      user.org_id as string,
      user.id as string,
      user.role_id,
      user.role,
      dto,
    );
  }

  @Post(':id/new-version')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canCreate')
  createNewVersion(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.formTemplateService.createNewVersion(
      user.org_id as string,
      user.id as string,
      id,
    );
  }

  @Patch(':id/versions/:version')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canEdit')
  updateVersion(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() dto: UpdateVersionDto,
  ) {
    return this.formTemplateService.updateVersion(
      user.org_id as string,
      id,
      version,
      dto,
    );
  }

  @Delete(':id/versions/:version')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canEdit')
  discardDraftVersion(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.formTemplateService.discardDraftVersion(
      user.org_id as string,
      id,
      version,
    );
  }

  @Patch(':id/versions/:version/publish')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canEdit')
  publishVersion(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() body: PublishVersionDto,
  ) {
    return this.formTemplateService.publishVersion(
      user.org_id as string,
      user.id as string,
      id,
      version,
      body?.notes,
    );
  }

  @Patch(':id/publish')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canEdit')
  publish(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PublishVersionDto,
  ) {
    return this.formTemplateService.publish(
      user.org_id as string,
      user.id as string,
      id,
      body?.notes,
    );
  }

  @Patch(':id/retire')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canEdit')
  retire(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.formTemplateService.retire(user.org_id as string, id);
  }

  @Patch('bulk-move')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canEdit')
  bulkMove(
    @User() user: AuthTokenPayload,
    @Body() dto: BulkMoveFormTemplateDto,
  ) {
    return this.formTemplateService.bulkMoveToFolder(
      user.org_id as string,
      dto.templateIds,
      dto.folderId,
      user.role_id,
      user.role,
    );
  }

  @Patch(':id/move')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canEdit')
  move(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveFormTemplateDto,
  ) {
    return this.formTemplateService.moveToFolder(
      user.org_id as string,
      id,
      dto.folderId,
      user.role_id,
      user.role,
    );
  }

  @Patch(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canEdit')
  update(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFormTemplateDto,
  ) {
    return this.formTemplateService.update(
      user.org_id as string,
      id,
      dto,
      user.role_id,
      user.role,
    );
  }
}
