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
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { FormSubmissionService } from './form-submission.service';
import { CreateFormSubmissionDto } from './dto/create-form-submission.dto';
import { ListFormSubmissionsDto } from './dto/list-form-submissions.dto';
import { UpdateFormSubmissionDto } from './dto/update-form-submission.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { createAdminFilesMulterOptions } from '@modules/files/admin-files-upload.storage';

@Controller('form-submission')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(
  Roles.ADMIN,
  Roles.SUPERADMIN,
  Roles.DSP,
  Roles.CARE_COORDINATOR,
)
export class FormSubmissionController {
  constructor(private readonly formSubmissionService: FormSubmissionService) {}

  @Get()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR)
  findAll(
    @User() user: AuthTokenPayload,
    @Query() query: ListFormSubmissionsDto,
  ) {
    return this.formSubmissionService.findAll(user.org_id as string, query);
  }

  @Get('my-submission/:templateId/:templateVersionId')
  @RolesDecorator(Roles.ADMIN, Roles.DSP, Roles.CARE_COORDINATOR)
  @RequirePermission(RbacModule.FORMS, 'canView')
  findMySubmission(
    @User() user: AuthTokenPayload,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @Param('templateVersionId', ParseUUIDPipe) templateVersionId: string,
  ) {
    return this.formSubmissionService.findMySubmission(
      user.org_id as string,
      user.id as string,
      user.role_id as string,
      templateId,
      templateVersionId,
    );
  }

  @Get('dsp/my-submission/:templateId/:templateVersionId')
  @RolesDecorator(Roles.DSP)
  findDspMySubmission(
    @User() user: AuthTokenPayload,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @Param('templateVersionId', ParseUUIDPipe) templateVersionId: string,
  ) {
    return this.formSubmissionService.findMySubmission(
      user.org_id as string,
      user.id as string,
      user.role_id as string,
      templateId,
      templateVersionId,
    );
  }

  @Get('client/:clientId/care-plans')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.FAMILY)
  findClientCarePlans(
    @User() user: AuthTokenPayload,
    @Param('clientId', ParseUUIDPipe) clientId: string,
  ) {
    return this.formSubmissionService.findClientCarePlans(
      user.org_id as string,
      clientId,
    );
  }

  @Get('dsp/client/:clientId/care-plans')
  @RolesDecorator(Roles.DSP)
  findDspClientCarePlans(
    @User() user: AuthTokenPayload,
    @Param('clientId', ParseUUIDPipe) clientId: string,
  ) {
    return this.formSubmissionService.findDspClientCarePlans(
      user.org_id as string,
      user.id as string,
      clientId,
    );
  }

  @Get(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR)
  findOne(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.formSubmissionService.findOne(user.org_id as string, id);
  }

  @Post()
  @RequirePermission(RbacModule.FORMS, 'canCreate')
  @UseInterceptors(AnyFilesInterceptor(createAdminFilesMulterOptions()))
  create(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateFormSubmissionDto,
    @UploadedFiles() files: Array<Express.Multer.File> = [],
  ) {
    return this.formSubmissionService.create(
      user.org_id as string,
      user.id as string,
      dto,
      files,
      { role: user.role, roleId: user.role_id as string },
    );
  }

  @Patch(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.FORMS, 'canEdit')
  @UseInterceptors(AnyFilesInterceptor(createAdminFilesMulterOptions()))
  update(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFormSubmissionDto,
    @UploadedFiles() files: Array<Express.Multer.File> = [],
  ) {
    return this.formSubmissionService.update(
      user.org_id as string,
      id,
      dto,
      files,
      {
        userId: user.id as string,
        role: user.role,
        roleId: user.role_id as string,
      },
    );
  }

  @Delete(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  remove(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.formSubmissionService.softDelete(user.org_id as string, id);
  }
}
