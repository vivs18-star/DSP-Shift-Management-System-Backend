import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { User } from '@common/decorators';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import { createAdminFilesMulterOptions } from './admin-files-upload.storage';
import { DirectUploadService } from './direct-upload.service';
import {
  AbortDirectUploadDto,
  CompleteDirectUploadDto,
  InitDirectUploadDto,
} from './dto/direct-upload.dto';
import type { ListFilesQueryDto } from './dto/list-files-query.dto';
import { PatchFileTagsDto } from './dto/patch-file-tags.dto';
import { UploadAdminFileDto } from './dto/upload-admin-file.dto';
import { FileRelatedEntityType } from './file-related-entity.enum';
import {
  parseTagsInput,
  toUploadedFileRecord,
  FilesService,
} from './files.service';
import { FileRecord } from './entities/file-record.entity';

const FILE_API_ROLES = [
  Roles.ADMIN,
  Roles.SUPERADMIN,
  Roles.CARE_COORDINATOR,
  Roles.DSP,
] as const;

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('files')
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly directUploadService: DirectUploadService,
  ) {}

  @Get()
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canView')
  async list(
    @User() user: AuthTokenPayload,
    @Query() query: ListFilesQueryDto,
  ) {
    const result = await this.filesService.findAllForOrg(user, query);
    return successResponse(result, 'Success');
  }

  /** Related-record type buckets (Client, DSP, System, …) with real counts. */
  @Get('buckets')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canView')
  async listBuckets(
    @User() user: AuthTokenPayload,
    @Query() query: ListFilesQueryDto,
  ) {
    const data = await this.filesService.listTypeBuckets(user, query);
    return successResponse(data, 'Success');
  }

  /** One bucket per related record (for example "Test DSP 4"), optionally searched. */
  @Get('record-buckets')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canView')
  async listRecordBuckets(
    @User() user: AuthTokenPayload,
    @Query() query: ListFilesQueryDto,
  ) {
    const result = await this.filesService.listRecordBuckets(user, query);
    return successResponse(result, 'Success');
  }

  @Post()
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canCreate')
  @UseInterceptors(
    FilesInterceptor('files', 25, createAdminFilesMulterOptions()),
  )
  async uploadAdmin(
    @User() user: AuthTokenPayload,
    @UploadedFiles() files: Array<Express.Multer.File>,
    @Body() body: UploadAdminFileDto,
  ) {
    const saved = await this.persistAdminUploads(user, files, body);
    return successResponse(
      {
        uploaded: saved.length,
        fileIds: saved.map((f) => f.id),
      },
      'Files uploaded successfully',
    );
  }

  /**
   * Large documents upload straight to S3 in parallel parts.
   * Disk storage and small files keep using multipart POST /files.
   */
  @Post('direct/init')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canCreate')
  async initDirectUpload(
    @User() user: AuthTokenPayload,
    @Body() body: InitDirectUploadDto,
  ) {
    const data = await this.directUploadService.init(user, body);
    return successResponse(data, 'Success');
  }

  @Post('direct/complete')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canCreate')
  async completeDirectUpload(
    @User() user: AuthTokenPayload,
    @Body() body: CompleteDirectUploadDto,
  ) {
    const data = await this.directUploadService.complete(user, body);
    return successResponse(data, 'Files uploaded successfully');
  }

  @Post('direct/abort')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canCreate')
  async abortDirectUpload(
    @User() user: AuthTokenPayload,
    @Body() body: AbortDirectUploadDto,
  ) {
    const data = await this.directUploadService.abort(user, body);
    return successResponse(data, 'Success');
  }

  @Post('upload')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canCreate')
  @UseInterceptors(
    FilesInterceptor('files', 25, createAdminFilesMulterOptions()),
  )
  async uploadAdminRecords(
    @User() user: AuthTokenPayload,
    @UploadedFiles() files: Array<Express.Multer.File>,
    @Body() body: UploadAdminFileDto,
  ) {
    const saved = await this.persistAdminUploads(user, files, body);
    return successResponse(
      saved.map(toUploadedFileRecord),
      'Files uploaded successfully',
    );
  }

  @Get(':id/versions')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canView')
  async listVersions(@Param('id') id: string, @User() user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const data = await this.filesService.listVersionsForOrg(id, user);
    return successResponse(data, 'Success');
  }

  @Post(':id/versions')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canCreate')
  @UseInterceptors(
    FilesInterceptor('files', 1, createAdminFilesMulterOptions()),
  )
  async uploadNewVersion(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @UploadedFiles() files: Array<Express.Multer.File>,
  ) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const file = files?.[0];
    if (!file) {
      throw new BadRequestException('File is required');
    }
    const record = await this.filesService.createNewVersionFromMulter({
      orgId,
      uploadedByUserId: user.id ?? null,
      parentFileId: id,
      file,
      profile: 'documentsAndImages',
      user,
    });
    return successResponse(
      {
        id: record.id,
        versionLabel: record.versionLabel,
        versionNumber: record.versionNumber,
      },
      'New version uploaded',
    );
  }

  @Patch(':id/tags')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canEdit')
  async patchTags(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() body: PatchFileTagsDto,
  ) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    await this.filesService.patchTagsForOrg(id, user, body.tags);
    return successResponse({ id }, 'Tags updated');
  }

  @Delete(':id')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canDelete')
  async remove(@Param('id') id: string, @User() user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    await this.filesService.softRemoveForOrg(id, user);
    return successResponse({ id }, 'File removed successfully');
  }

  @Get(':id/download')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canView')
  async download(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const record = await this.filesService.findOneAccessibleForUser(id, user);
    await this.filesService.streamFileToResponse(record, res);
  }

  @Get(':id')
  @RolesDecorator(...FILE_API_ROLES)
  @RequirePermission(RbacModule.FILES, 'canView')
  async getSignedDownload(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const data = await this.filesService.getSignedDownloadForOrg(id, user);
    return successResponse(data, 'Success');
  }

  private async persistAdminUploads(
    user: AuthTokenPayload,
    files: Array<Express.Multer.File>,
    body: UploadAdminFileDto,
  ): Promise<FileRecord[]> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const relatedEntityId =
      body.relatedEntityType === FileRelatedEntityType.SYSTEM
        ? orgId
        : body.relatedEntityId;
    if (!relatedEntityId) {
      throw new BadRequestException('relatedEntityId is required');
    }
    await this.filesService.assertCanAttachRelatedEntity(
      user,
      body.relatedEntityType,
      relatedEntityId,
    );
    const tags =
      body.relatedEntityType === FileRelatedEntityType.SYSTEM &&
      body.systemRecordName?.trim()
        ? parseTagsInput(`${body.systemRecordName.trim()},${body.tags ?? ''}`)
        : parseTagsInput(body.tags);
    const { saved } = await this.filesService.saveUploadedFilesFromMulter({
      orgId,
      uploadedByUserId: user.id ?? null,
      relatedEntityType: body.relatedEntityType,
      relatedEntityId,
      files: files ?? [],
      profile: 'documentsAndImages',
      documentType: body.documentType ?? null,
      clientFileTypeId: body.clientFileTypeId ?? null,
      effectiveDate: body.effectiveDate ?? null,
      expirationDate: body.expirationDate ?? null,
      expiresAt: body.expiresAt ?? null,
      tags,
    });
    return saved;
  }
}
