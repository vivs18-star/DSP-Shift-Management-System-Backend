import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  BadRequestException,
  Param,
  Post,
  Put,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { User } from '@common/decorators';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type {
  AuthTokenPayload,
  CommonPaginationOptionType,
} from '@common/types';
import { Roles, RbacModule } from '@common/constants';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { paginationOption, successResponse } from '@common/utils';
import { CareCoordinatorService } from './care-coordinator.service';
import { CreateCareCoordinatorDto } from './dto/create-care-coordinator.dto';
import { UpdateCareCoordinatorDto } from './dto/update-care-coordinator.dto';
import { createCareCoordinatorFilesMulterOptions } from './care-coordinator-upload.storage';
import { UploadCareCoordinatorFilesBodyDto } from '@modules/files/dto/upload-care-coordinator-files-body.dto';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { parseTagsInput, FilesService } from '@modules/files/files.service';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('care-coordinators')
export class CareCoordinatorController {
  constructor(
    private readonly careCoordinatorService: CareCoordinatorService,
    private readonly filesService: FilesService,
  ) {}

  @Post()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CARE_COORDINATORS, 'canCreate')
  create(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateCareCoordinatorDto,
  ) {
    return this.careCoordinatorService.create(dto, user);
  }

  @Get()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CARE_COORDINATORS, 'canView')
  findAll(
    @User() user: AuthTokenPayload,
    @Query() query: CommonPaginationOptionType & { type?: string },
  ) {
    return this.careCoordinatorService.findAll(user, {
      ...paginationOption(query),
      type: query.type,
    });
  }

  @Get('check-phone')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CARE_COORDINATORS, 'canView')
  checkPhone(
    @User() user: AuthTokenPayload,
    @Query('phone') phone: string,
    @Query('excludeCareCoordinatorId') excludeCareCoordinatorId?: string,
  ) {
    if (!phone?.trim()) {
      throw new BadRequestException('Phone number is required');
    }
    return this.careCoordinatorService.checkCareCoordinatorPhoneAvailable(
      phone,
      user,
      excludeCareCoordinatorId,
    );
  }

  @Get(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CARE_COORDINATORS, 'canView')
  async findOne(@Param('id') id: string, @User() user: AuthTokenPayload) {
    const data = await this.careCoordinatorService.findOne(id, user.org_id);
    return successResponse(data, 'Success');
  }

  @Put(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CARE_COORDINATORS, 'canEdit')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCareCoordinatorDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.careCoordinatorService.update(id, dto, user);
  }

  @Delete(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CARE_COORDINATORS, 'canDelete')
  remove(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.careCoordinatorService.softRemove(id, user);
  }

  @Post(':id/files')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CARE_COORDINATORS, 'canCreate')
  @UseInterceptors(
    FilesInterceptor('files', 25, createCareCoordinatorFilesMulterOptions()),
  )
  async uploadFiles(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @UploadedFiles() files: Array<Express.Multer.File>,
    @Body() body?: UploadCareCoordinatorFilesBodyDto,
  ) {
    await this.careCoordinatorService.assertExistsForOrg(id, user.org_id);
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const b = body ?? {};
    const tags = parseTagsInput(b.tags);
    const { saved } = await this.filesService.saveUploadedFilesFromMulter({
      orgId,
      uploadedByUserId: user.id ?? null,
      relatedEntityType: FileRelatedEntityType.CARE_COORDINATOR,
      relatedEntityId: id,
      files: files ?? [],
      profile: 'documentsAndImages',
      documentType: b.documentType?.trim() || null,
      tags,
    });
    return successResponse(
      {
        uploaded: saved.length,
        fileIds: saved.map((f) => f.id),
      },
      'Files uploaded successfully',
    );
  }
}
