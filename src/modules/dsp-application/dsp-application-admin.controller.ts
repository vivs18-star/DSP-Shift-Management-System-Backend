import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { DspApplicationService } from './dsp-application.service';
import { DspApplicationConvertService } from './dsp-application-convert.service';
import { DspApplicationInviteEmailService } from './dsp-application-invite-email.service';
import { ApplicationQueryDto } from './dto/application-query.dto';
import {
  BulkDspApplicationInviteEmailDto,
  SingleDspApplicationInviteEmailDto,
  UpdateDspApplicationInviteEmailTemplateDto,
} from './dto/dsp-application-invite-email.dto';

@Controller('dsp-applications')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
export class DspApplicationAdminController {
  constructor(
    private readonly service: DspApplicationService,
    private readonly convertService: DspApplicationConvertService,
    private readonly inviteEmailService: DspApplicationInviteEmailService,
  ) {}

  // ─── Badge count ───────────────────────────────────────────────

  @Get('count')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canView')
  count(@User() user: AuthTokenPayload) {
    return this.service.countNew(user.org_id!);
  }

  // ─── Invite email template ─────────────────────────────────────

  @Get('invite-email-template')
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  getInviteEmailTemplate(@User() user: AuthTokenPayload) {
    return this.inviteEmailService.getTemplate(user.org_id!);
  }

  @Patch('invite-email-template')
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  @UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
  updateInviteEmailTemplate(
    @User() user: AuthTokenPayload,
    @Body() dto: UpdateDspApplicationInviteEmailTemplateDto,
  ) {
    return this.inviteEmailService.updateTemplate(user.org_id!, dto);
  }

  // ─── List with filters ────────────────────────────────────────

  @Get()
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canView')
  @UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
  list(@User() user: AuthTokenPayload, @Query() query: ApplicationQueryDto) {
    return this.service.list(user.org_id!, query);
  }

  // ─── Single detail ────────────────────────────────────────────

  @Get(':id')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canView')
  detail(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.service.getDetail(user.org_id!, id);
  }

  // ─── Archive ──────────────────────────────────────────────────

  @Patch(':id/archive')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canEdit')
  archive(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.service.archive(user.org_id!, id);
  }

  // ─── Convert to DSP ──────────────────────────────────────────

  @Post(':id/convert')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canCreate')
  convert(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.convertService.convert(user, id);
  }

  // ─── Link management ─────────────────────────────────────────

  @Get('link/info')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canView')
  linkInfo(@User() user: AuthTokenPayload) {
    return this.service.getLinkInfo(user.org_id!);
  }

  @Post('link/regenerate')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canEdit')
  regenerateLink(@User() user: AuthTokenPayload) {
    return this.service.regenerateLink(user.org_id!);
  }

  @Post('link/toggle')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canEdit')
  toggleLink(
    @User() user: AuthTokenPayload,
    @Body('enabled') enabled: boolean,
  ) {
    return this.service.toggleLink(user.org_id!, enabled);
  }

  @Post('link/email')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canEdit')
  @UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
  async emailLink(
    @User() user: AuthTokenPayload,
    @Body() dto: SingleDspApplicationInviteEmailDto,
    @Headers('origin') origin?: string,
  ) {
    // dto.applicationUrl is ignored: the link is built server-side (FE-17).
    await this.inviteEmailService.sendSingleInvite(
      user.org_id!,
      dto.to,
      origin,
    );
    return { sent: true };
  }

  @Post('link/bulk-email')
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canEdit')
  @UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
  bulkEmailLink(
    @User() user: AuthTokenPayload,
    @Body() dto: BulkDspApplicationInviteEmailDto,
    @Headers('origin') origin?: string,
  ) {
    return this.inviteEmailService.sendBulkInvites(
      user.org_id!,
      dto.emails,
      origin,
    );
  }
}
