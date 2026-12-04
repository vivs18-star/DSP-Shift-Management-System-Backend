import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { FormFolderService } from './form-folder.service';
import { CreateFormFolderDto } from './dto/create-form-folder.dto';
import { UpdateFormFolderDto } from './dto/update-form-folder.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { User } from '@common/decorators';
import type {
  AuthTokenPayload,
  CommonPaginationOptionType,
} from '@common/types';
import { Roles, RbacModule } from '@common/constants';
import { paginationOption } from '@common/utils';

@Controller('form-folder')
@UseGuards(JwtAuthGuard)
export class FormFolderController {
  constructor(private readonly formFolderService: FormFolderService) {}

  @Get()
  @UseGuards(RolesGuard, PermissionsGuard)
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canView')
  findAll(@User() user: AuthTokenPayload) {
    return this.formFolderService.findAll(user.org_id as string);
  }

  @Get('tree')
  @UseGuards(RolesGuard)
  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  getTree(@User() user: AuthTokenPayload): Promise<unknown> {
    return this.formFolderService.getTree(
      user.org_id as string,
      user.role_id,
      user.role,
    );
  }

  @Get(':id')
  @UseGuards(RolesGuard, PermissionsGuard)
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canView')
  findOne(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.formFolderService.findOne(user.org_id as string, id);
  }

  @Get(':id/contents')
  @UseGuards(RolesGuard)
  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  getFolderContents(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CommonPaginationOptionType,
  ) {
    return this.formFolderService.getFolderContents(
      user.org_id as string,
      id,
      user.role_id,
      user.role,
      paginationOption(query),
    );
  }

  @Post()
  @UseGuards(RolesGuard, PermissionsGuard)
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canCreate')
  create(@User() user: AuthTokenPayload, @Body() dto: CreateFormFolderDto) {
    return this.formFolderService.create(
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Patch(':id')
  @UseGuards(RolesGuard, PermissionsGuard)
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canEdit')
  update(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFormFolderDto,
  ) {
    return this.formFolderService.update(user.org_id as string, id, dto);
  }

  @Delete(':id')
  @UseGuards(RolesGuard, PermissionsGuard)
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FORM_BUILDER, 'canDelete')
  remove(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.formFolderService.remove(user.org_id as string, id);
  }
}
