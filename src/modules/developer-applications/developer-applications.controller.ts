import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { DeveloperApplicationsService } from './developer-applications.service';
import { CreateDeveloperApplicationDto } from './dto/developer-application.dto';

@ApiTags('Developer Applications')
@ApiBearerAuth()
@Controller('developer-applications')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
export class DeveloperApplicationsController {
  constructor(private readonly service: DeveloperApplicationsService) {}

  @Get()
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  @ApiOperation({
    summary: 'List My Applications for the current organization',
    description:
      'Credential secrets are never returned; only the key prefix and status.',
  })
  list(@User() user: AuthTokenPayload) {
    return this.service.listApplications(this.service.actorFromUser(user));
  }

  @Post()
  @RequirePermission(RbacModule.SETTINGS, 'canCreate')
  @ApiOperation({
    summary: 'Create a RiverGrand API application in the current organization',
  })
  create(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateDeveloperApplicationDto,
  ) {
    return this.service.createApplication(
      this.service.actorFromUser(user),
      dto,
    );
  }

  @Get(':id')
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  @ApiOperation({
    summary: 'Application detail with masked credential history',
  })
  detail(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.getApplication(this.service.actorFromUser(user), id);
  }

  @Post(':id/credentials/sandbox')
  @RequirePermission(RbacModule.SETTINGS, 'canCreate')
  @ApiOperation({
    summary: 'Issue the Sandbox credential',
    description:
      'Returns the API key once. Only one active Sandbox credential is allowed per application.',
  })
  issueSandbox(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.issueSandboxCredential(
      this.service.actorFromUser(user),
      id,
    );
  }

  @Post(':id/credentials/sandbox/rotate')
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  @ApiOperation({
    summary: 'Rotate the Sandbox credential',
    description:
      'Revokes the current key immediately (no grace period) and returns a new key once.',
  })
  rotateSandbox(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.rotateSandboxCredential(
      this.service.actorFromUser(user),
      id,
    );
  }

  @Post(':id/credentials/sandbox/revoke')
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  @ApiOperation({
    summary: 'Revoke the Sandbox credential',
    description:
      'The key and any machine access tokens minted from it stop authenticating immediately.',
  })
  revokeSandbox(
    @User() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.revokeSandboxCredential(
      this.service.actorFromUser(user),
      id,
    );
  }
}
