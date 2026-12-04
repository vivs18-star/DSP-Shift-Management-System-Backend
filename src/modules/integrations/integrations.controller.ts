import {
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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RbacModule, Roles } from '@common/constants';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { adminFilesStorage } from '@modules/files/admin-files-upload.storage';
import { eXPRESBillingCsvDto } from './dto/eXPRES-billing-csv.dto';
import { eXPRESExportQueryDto } from './dto/eXPRES-export-query.dto';
import {
  CreateeXPRESDestinationMappingDto,
  CreateeXPRESTemplateDto,
  ListeXPRESTemplatesQueryDto,
  UpdateeXPRESDestinationMappingDto,
  UpdateeXPRESTemplateDto,
} from './dto/eXPRES-template.dto';
import { IntegrationsService } from './integrations.service';

@ApiTags('Integrations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get('billing-export-targets')
  @RequirePermission(RbacModule.BILLING, 'canView')
  listBillingExportTargets(@User() user: AuthTokenPayload) {
    return this.integrationsService.listBillingExportTargets(
      this.requireOrgId(user),
    );
  }

  @Post('eXPRES/billing-csv')
  @RequirePermission(RbacModule.BILLING, 'canCreate')
  @ApiOperation({
    summary: 'Export the eXPRES billing CSV for the selected timesheets',
    description:
      'Approved timesheets are checked with the shared billing readiness rule. Without excludeFlagged, any flagged timesheet fails the request with 422 { message, code: "BILLING_NOT_READY", flagged: [{ visitId, dspName, clientName, date, reasons }] }. With excludeFlagged=true, only valid timesheets are exported; excludedCount is returned in the body and the X-Billing-Excluded-Count header.',
  })
  @ApiResponse({
    status: 422,
    description: 'One or more selected timesheets are not ready to bill.',
  })
  async exporteXPRESBillingCsv(
    @User() user: AuthTokenPayload,
    @Body() dto: eXPRESBillingCsvDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.integrationsService.exporteXPRESBillingCsv(
      this.requireOrgId(user),
      dto,
    );
    res.setHeader('X-Billing-Excluded-Count', String(result.excludedCount));
    return result;
  }

  @Get('eXPRES/export-rows')
  @RequirePermission(RbacModule.BILLING, 'canView')
  getExportRows(
    @User() user: AuthTokenPayload,
    @Query() query: eXPRESExportQueryDto,
  ) {
    return this.integrationsService.geteXPRESExportRows(
      this.requireOrgId(user),
      query,
    );
  }

  @Get('eXPRES/templates')
  @RequirePermission(RbacModule.BILLING, 'canView')
  listTemplates(
    @User() user: AuthTokenPayload,
    @Query() query: ListeXPRESTemplatesQueryDto,
  ) {
    const archived = query.archived === true || query.archived === 'true';
    return this.integrationsService.listTemplates(
      this.requireOrgId(user),
      archived,
    );
  }

  @Post('eXPRES/templates')
  @RequirePermission(RbacModule.BILLING, 'canCreate')
  createTemplate(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateeXPRESTemplateDto,
  ) {
    return this.integrationsService.createTemplate(
      this.requireOrgId(user),
      dto,
    );
  }

  @Patch('eXPRES/templates/:id')
  @RequirePermission(RbacModule.BILLING, 'canEdit')
  updateTemplate(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateeXPRESTemplateDto,
  ) {
    return this.integrationsService.updateTemplate(
      this.requireOrgId(user),
      id,
      dto,
    );
  }

  @Delete('eXPRES/templates/:id')
  @RequirePermission(RbacModule.BILLING, 'canDelete')
  removeTemplate(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.integrationsService.removeTemplate(this.requireOrgId(user), id);
  }

  @Post('eXPRES/templates/:id/restore')
  @RequirePermission(RbacModule.BILLING, 'canEdit')
  restoreTemplate(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.integrationsService.restoreTemplate(
      this.requireOrgId(user),
      id,
    );
  }

  @Post('eXPRES/templates/:id/file')
  @RequirePermission(RbacModule.BILLING, 'canEdit')
  @UseInterceptors(FileInterceptor('file', { storage: adminFilesStorage }))
  uploadTemplateFile(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.integrationsService.uploadTemplateFile(
      this.requireOrgId(user),
      id,
      file,
    );
  }

  @Get('eXPRES/templates/:templateId/destination-mappings')
  @RequirePermission(RbacModule.BILLING, 'canView')
  listMappings(
    @User() user: AuthTokenPayload,
    @Param('templateId') templateId: string,
  ) {
    return this.integrationsService.listDestinationMappings(
      this.requireOrgId(user),
      templateId,
    );
  }

  @Post('eXPRES/templates/:templateId/destination-mappings')
  @RequirePermission(RbacModule.BILLING, 'canCreate')
  createMapping(
    @User() user: AuthTokenPayload,
    @Param('templateId') templateId: string,
    @Body() dto: CreateeXPRESDestinationMappingDto,
  ) {
    return this.integrationsService.createDestinationMapping(
      this.requireOrgId(user),
      templateId,
      dto,
    );
  }

  @Patch('eXPRES/templates/:templateId/destination-mappings/:id')
  @RequirePermission(RbacModule.BILLING, 'canEdit')
  updateMapping(
    @User() user: AuthTokenPayload,
    @Param('templateId') templateId: string,
    @Param('id') id: string,
    @Body() dto: UpdateeXPRESDestinationMappingDto,
  ) {
    return this.integrationsService.updateDestinationMapping(
      this.requireOrgId(user),
      templateId,
      id,
      dto,
    );
  }

  @Delete('eXPRES/templates/:templateId/destination-mappings/:id')
  @RequirePermission(RbacModule.BILLING, 'canDelete')
  removeMapping(
    @User() user: AuthTokenPayload,
    @Param('templateId') templateId: string,
    @Param('id') id: string,
  ) {
    return this.integrationsService.removeDestinationMapping(
      this.requireOrgId(user),
      templateId,
      id,
    );
  }

  private requireOrgId(user: AuthTokenPayload): string {
    if (!user.org_id) throw new NotFoundException('Organization not found');
    return user.org_id;
  }
}
