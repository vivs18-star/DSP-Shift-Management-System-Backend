import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '@common/constants';
import { User } from '@common/decorators';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import { ACCOUNT_DELETION_COPY } from './constants/account-deletion.constants';
import { CreateAccountDeletionRequestDto } from './dto/create-account-deletion-request.dto';
import { SupportTicketsService } from './support-tickets.service';

/**
 * Profile Settings → Account → Delete Account.
 *
 * Open to every signed-in user (no module permission required): Apple
 * requires that anyone with an account can start deletion from the app.
 * The request becomes an ACCOUNT_DELETION ticket in the existing admin
 * Support Tickets screen.
 */
@ApiTags('Account Deletion')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('account-deletion-request')
export class AccountDeletionController {
  constructor(private readonly supportTicketsService: SupportTicketsService) {}

  @Get()
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.FAMILY,
    Roles.RESPONSIBLE_PARTY,
  )
  @ApiOperation({
    summary:
      'Current user’s pending account deletion request (pending, requestedAt) for "Deletion requested on [date]".',
  })
  getMine(@User() user: AuthTokenPayload) {
    return this.supportTicketsService.getAccountDeletionRequest(user);
  }

  @Post()
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.FAMILY,
    Roles.RESPONSIBLE_PARTY,
  )
  @ApiOperation({
    summary:
      'Ask your organization to delete your account. Creates an "Account deletion" support ticket for the org administrators.',
  })
  @ApiConflictResponse({
    description: 'A deletion request is already pending for this account.',
  })
  create(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateAccountDeletionRequestDto,
  ) {
    return this.supportTicketsService.requestAccountDeletion(user, dto);
  }

  @Get('copy')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.FAMILY,
    Roles.RESPONSIBLE_PARTY,
  )
  @ApiOperation({
    summary:
      'User-facing wording for the deletion flow in English, Spanish and Russian.',
  })
  getCopy() {
    return successResponse(ACCOUNT_DELETION_COPY, 'Account deletion copy');
  }
}
