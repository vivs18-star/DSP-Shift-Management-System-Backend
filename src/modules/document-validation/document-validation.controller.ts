import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { DocumentValidationService } from './document-validation.service';
import {
  ListDocumentValidationFindingsQueryDto,
  ListDocumentValidationRunsQueryDto,
  ReviewDocumentValidationFindingDto,
  StartDocumentValidationAiAuditDto,
  StartDocumentValidationBotRunDto,
} from './dto/document-validation.dto';

@ApiTags('Document validation')
@ApiBearerAuth()
@Controller('document-validation')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class DocumentValidationController {
  constructor(
    private readonly documentValidationService: DocumentValidationService,
  ) {}

  @Get('findings')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FILES, 'canView')
  listFindings(
    @User() user: AuthTokenPayload,
    @Query() query: ListDocumentValidationFindingsQueryDto,
  ) {
    return this.documentValidationService.listFindings(
      user.org_id as string,
      query,
    );
  }

  @Patch('findings/:id/review')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FILES, 'canEdit')
  reviewFinding(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDocumentValidationFindingDto,
  ) {
    return this.documentValidationService.reviewFinding(
      id,
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Get('runs')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FILES, 'canView')
  listRuns(
    @User() user: AuthTokenPayload,
    @Query() query: ListDocumentValidationRunsQueryDto,
  ) {
    return this.documentValidationService.listRuns(
      user.org_id as string,
      query,
    );
  }

  @Post('runs/bot')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FILES, 'canEdit')
  startBotRun(
    @User() user: AuthTokenPayload,
    @Body() dto: StartDocumentValidationBotRunDto,
  ) {
    return this.documentValidationService.startBotRun(
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Post('runs/ai-audit')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FILES, 'canEdit')
  startAiAudit(
    @User() user: AuthTokenPayload,
    @Body() dto: StartDocumentValidationAiAuditDto,
  ) {
    return this.documentValidationService.startAiAudit(
      user.org_id as string,
      user.id as string,
      dto,
    );
  }
}
