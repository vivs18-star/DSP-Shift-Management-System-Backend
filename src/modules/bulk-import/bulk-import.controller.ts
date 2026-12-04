import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { memoryStorage } from 'multer';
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
import { BulkImportService, ImportReport } from './bulk-import.service';
import {
  buildTemplateCsv,
  IMPORT_TEMPLATES,
  ImportEntity,
  isImportEntity,
  LIST_SEPARATOR,
  MAX_IMPORT_DOCUMENTS,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  templateHeader,
} from './import-templates';

type ImportUploads = {
  file?: Express.Multer.File[];
  documents?: Express.Multer.File[];
};

const importUploadInterceptor = FileFieldsInterceptor(
  [
    { name: 'file', maxCount: 1 },
    { name: 'documents', maxCount: MAX_IMPORT_DOCUMENTS },
  ],
  {
    storage: memoryStorage(),
    limits: {
      fileSize: MAX_IMPORT_FILE_BYTES,
      files: MAX_IMPORT_DOCUMENTS + 1,
    },
  },
);

export function parseFlag(value: string | undefined, fallback: boolean) {
  if (value === undefined || value === '') return fallback;
  return ['true', '1', 'yes'].includes(String(value).trim().toLowerCase());
}

/**
 * Bulk CSV import for DSPs, care coordinators, clients and responsible parties.
 *
 * Workflow: download a template → fill it from the old system → POST it with
 * `dryRun=true` to get a per-row report → fix errors → POST again without
 * `dryRun`. Documents are uploaded in the same multipart request and linked
 * by file name through the `documents` column.
 */
@ApiTags('Bulk import')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('bulk-import')
export class BulkImportController {
  constructor(private readonly bulkImportService: BulkImportService) {}

  @Get('templates')
  @ApiOperation({
    summary: 'List import templates, columns and the required import order',
  })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  listTemplates() {
    return successResponse(
      {
        importOrder: IMPORT_TEMPLATES.map((t) => t.entity),
        listSeparator: LIST_SEPARATOR,
        maxRowsPerImport: MAX_IMPORT_ROWS,
        maxDocumentsPerImport: MAX_IMPORT_DOCUMENTS,
        templates: IMPORT_TEMPLATES.map((t) => ({
          ...t,
          headers: t.columns.map(templateHeader),
          downloadPath: `/api/bulk-import/templates/${t.entity}`,
          importPath: `/api/bulk-import/${t.entity}`,
        })),
      },
      'Success',
    );
  }

  @Get('templates/:entity')
  @ApiOperation({ summary: 'Download the CSV import template for one entity' })
  @ApiQuery({
    name: 'example',
    required: false,
    description: 'When true, adds one example row under the header',
  })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  downloadTemplate(
    @Param('entity') entity: string,
    @Res() res: Response,
    @Query('example') example?: string,
  ) {
    if (!isImportEntity(entity)) {
      throw new BadRequestException(
        `Unknown import template "${entity}". Use one of: ${Object.values(ImportEntity).join(', ')}`,
      );
    }
    const csv = buildTemplateCsv(entity, parseFlag(example, false));
    const filename = `${entity}-import-template.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  }

  @Post(ImportEntity.DSP)
  @ApiOperation({ summary: 'Import DSPs from CSV (step 1)' })
  @ApiConsumes('multipart/form-data')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.USERS, 'canCreate')
  @UseInterceptors(importUploadInterceptor)
  importDsps(
    @User() user: AuthTokenPayload,
    @UploadedFiles() uploads: ImportUploads,
    @Query('dryRun') dryRun?: string,
    @Query('sendInvites') sendInvites?: string,
    @Headers('origin') origin?: string,
  ) {
    return this.run(ImportEntity.DSP, user, uploads, {
      dryRun,
      sendInvites,
      origin,
    });
  }

  @Post(ImportEntity.CARE_COORDINATOR)
  @ApiOperation({ summary: 'Import care coordinators from CSV (step 2)' })
  @ApiConsumes('multipart/form-data')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CARE_COORDINATORS, 'canCreate')
  @UseInterceptors(importUploadInterceptor)
  importCareCoordinators(
    @User() user: AuthTokenPayload,
    @UploadedFiles() uploads: ImportUploads,
    @Query('dryRun') dryRun?: string,
  ) {
    return this.run(ImportEntity.CARE_COORDINATOR, user, uploads, { dryRun });
  }

  @Post(ImportEntity.CLIENT)
  @ApiOperation({ summary: 'Import clients from CSV (step 3)' })
  @ApiConsumes('multipart/form-data')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canCreate')
  @UseInterceptors(importUploadInterceptor)
  importClients(
    @User() user: AuthTokenPayload,
    @UploadedFiles() uploads: ImportUploads,
    @Query('dryRun') dryRun?: string,
  ) {
    return this.run(ImportEntity.CLIENT, user, uploads, { dryRun });
  }

  @Post(ImportEntity.RESPONSIBLE_PARTY)
  @ApiOperation({ summary: 'Import responsible parties from CSV (step 4)' })
  @ApiConsumes('multipart/form-data')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.USERS, 'canCreate')
  @UseInterceptors(importUploadInterceptor)
  importResponsibleParties(
    @User() user: AuthTokenPayload,
    @UploadedFiles() uploads: ImportUploads,
    @Query('dryRun') dryRun?: string,
    @Query('sendInvites') sendInvites?: string,
    @Headers('origin') origin?: string,
  ) {
    return this.run(ImportEntity.RESPONSIBLE_PARTY, user, uploads, {
      dryRun,
      sendInvites,
      origin,
    });
  }

  private async run(
    entity: ImportEntity,
    user: AuthTokenPayload,
    uploads: ImportUploads | undefined,
    flags: { dryRun?: string; sendInvites?: string; origin?: string },
  ) {
    const report: ImportReport = await this.bulkImportService.runImport(
      entity,
      user,
      uploads?.file?.[0],
      uploads?.documents ?? [],
      {
        dryRun: parseFlag(flags.dryRun, false),
        sendInvites: parseFlag(flags.sendInvites, false),
        origin: flags.origin,
      },
    );
    const message = report.dryRun
      ? `Validation finished: ${report.valid} valid, ${report.skipped} skipped, ${report.failed} with errors`
      : `Import finished: ${report.created} created, ${report.skipped} skipped, ${report.failed} failed`;
    return successResponse(report, message);
  }
}
