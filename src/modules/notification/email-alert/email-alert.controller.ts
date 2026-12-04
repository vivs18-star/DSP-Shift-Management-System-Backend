import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { User } from '@common/decorators';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { RbacModule, Roles } from '@common/constants';
import { paginationOption } from '@common/utils';
import type {
  AuthTokenPayload,
  CommonPaginationOptionType,
} from '@common/types';
import {
  CreateEmailAlertDto,
  UpdateEmailAlertDto,
  UpdateEmailAlertStatusDto,
  UpdateHardCodedEmailAlertDto,
} from './dto/email-alert.dto';
import { EmailAlertService } from './email-alert.service';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('email-alerts')
export class EmailAlertController {
  constructor(private readonly emailAlertService: EmailAlertService) {}

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canView')
  @Get()
  findAll(
    @User() user: AuthTokenPayload,
    @Query() query: CommonPaginationOptionType,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.findAll(user.org_id, paginationOption(query));
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canView')
  @Get('recipient-options')
  getRecipientOptions(@User() user: AuthTokenPayload) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.getRecipientOptions(user.org_id);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canView')
  @Get('hard-coded')
  findAllHardCoded(@User() user: AuthTokenPayload) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.findAllHardCoded(user.org_id);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canEdit')
  @Put('hard-coded/:key')
  updateHardCoded(
    @User() user: AuthTokenPayload,
    @Param('key') key: string,
    @Body() dto: UpdateHardCodedEmailAlertDto,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.updateHardCoded(key, dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canView')
  @Get('hard-coded/:key/delivery-logs')
  findHardCodedDeliveryLogs(
    @User() user: AuthTokenPayload,
    @Param('key') key: string,
    @Query() query: CommonPaginationOptionType,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.findHardCodedDeliveryLogs(
      user.org_id,
      key,
      paginationOption(query),
    );
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canEdit')
  @Post('hard-coded/:key/delivery-logs/:logId/resend')
  resendHardCodedDeliveryLog(
    @User() user: AuthTokenPayload,
    @Param('key') key: string,
    @Param('logId') logId: string,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.resendHardCodedDeliveryLog(
      user.org_id,
      key,
      logId,
    );
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canEdit')
  @Post('hard-coded/:key/trigger-batches/:batchId/resend')
  resendHardCodedTriggerBatch(
    @User() user: AuthTokenPayload,
    @Param('key') key: string,
    @Param('batchId') batchId: string,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.resendHardCodedTriggerBatch(
      user.org_id,
      key,
      batchId,
    );
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canView')
  @Get(':id')
  findOne(@User() user: AuthTokenPayload, @Param('id') id: string) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.findOne(id, user.org_id);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canView')
  @Get(':id/delivery-logs')
  findDeliveryLogs(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Query() query: CommonPaginationOptionType,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.findDeliveryLogs(
      id,
      user.org_id,
      paginationOption(query),
    );
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canCreate')
  @Post()
  create(@User() user: AuthTokenPayload, @Body() dto: CreateEmailAlertDto) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.create(dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canEdit')
  @Put(':id')
  update(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateEmailAlertDto,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.update(id, dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canEdit')
  @Put(':id/status')
  updateStatus(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateEmailAlertStatusDto,
  ) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.updateStatus(id, dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.EMAIL_ALERTS, 'canDelete')
  @Delete(':id')
  remove(@User() user: AuthTokenPayload, @Param('id') id: string) {
    if (!user.org_id) throw new UnauthorizedException('Unauthorized');
    return this.emailAlertService.remove(id, user);
  }
}
