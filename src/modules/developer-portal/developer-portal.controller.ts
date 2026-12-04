import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DeveloperPortalService } from './developer-portal.service';
import {
  PortalAuthGuard,
  RequirePortalPermission,
} from './guards/portal-auth.guard';
import { PortalPermission } from './developer-portal.constants';
import type {
  PortalRequest,
  PortalSessionContext,
} from './developer-portal.types';
import {
  PortalLoginDto,
  PortalRegisterDto,
  PortalUserRoleDto,
  PortalUserStatusDto,
  PortalUsersQueryDto,
} from './dto/developer-portal.dto';

const sessionOf = (req: PortalRequest): PortalSessionContext =>
  req.portalSession as PortalSessionContext;

@ApiTags('Developer Portal Auth')
@Controller('developer-portal/auth')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class DeveloperPortalAuthController {
  constructor(private readonly service: DeveloperPortalService) {}

  @ApiOperation({
    summary: 'Register a developer account (pending Altis approval)',
  })
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  register(@Body() dto: PortalRegisterDto) {
    return this.service.register(dto);
  }

  @ApiOperation({
    summary: 'Sign in; the org context is resolved from the account',
  })
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(@Body() dto: PortalLoginDto) {
    return this.service.login(dto);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Current portal session (user, org, role)' })
  @UseGuards(PortalAuthGuard)
  @Get('me')
  me(@Req() req: PortalRequest) {
    return this.service.getSession(sessionOf(req));
  }
}

@ApiTags('Developer Portal Team')
@ApiBearerAuth()
@Controller('developer-portal/team')
@UseGuards(PortalAuthGuard)
export class DeveloperPortalTeamController {
  constructor(private readonly service: DeveloperPortalService) {}

  @ApiOperation({ summary: "List the session organization's team" })
  @RequirePortalPermission(PortalPermission.TEAM_READ)
  @Get()
  list(@Req() req: PortalRequest) {
    return this.service.listTeam(sessionOf(req));
  }

  @ApiOperation({
    summary: 'Change a teammate role within the session organization',
  })
  @RequirePortalPermission(PortalPermission.TEAM_MANAGE)
  @Patch(':id/role')
  changeRole(
    @Req() req: PortalRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: PortalUserRoleDto,
  ) {
    return this.service.changeTeamMemberRole(sessionOf(req), id, dto.role);
  }
}

@ApiTags('Developer Portal Admin (Altis)')
@ApiBearerAuth()
@Controller('developer-portal/admin/users')
@UseGuards(PortalAuthGuard)
export class DeveloperPortalAdminController {
  constructor(private readonly service: DeveloperPortalService) {}

  @ApiOperation({ summary: 'List portal users across organizations' })
  @RequirePortalPermission(PortalPermission.USERS_APPROVE)
  @Get()
  list(@Req() req: PortalRequest, @Query() query: PortalUsersQueryDto) {
    return this.service.adminListUsers(sessionOf(req), query);
  }

  @ApiOperation({ summary: 'Approve (enable) or disable a portal user' })
  @RequirePortalPermission(PortalPermission.USERS_APPROVE)
  @Patch(':id/status')
  setStatus(
    @Req() req: PortalRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: PortalUserStatusDto,
  ) {
    return this.service.adminSetUserStatus(sessionOf(req), id, dto.status);
  }

  @ApiOperation({ summary: 'Assign a portal role' })
  @RequirePortalPermission(PortalPermission.ROLES_ASSIGN)
  @Patch(':id/role')
  setRole(
    @Req() req: PortalRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: PortalUserRoleDto,
  ) {
    return this.service.adminSetUserRole(sessionOf(req), id, dto.role);
  }
}
