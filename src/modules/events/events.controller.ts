import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { EventsService } from './events.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { EventsCalendarQueryDto } from './dto/events-calendar-query.dto';

const EVENT_ROLES = [Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP];

@ApiTags('Events')
@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  // ── Public ICS feed (token-authenticated, no JWT) ─────────────────

  @Get('ical/:token')
  @ApiOperation({ summary: 'Public ICS subscription feed for a user token' })
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'no-cache, no-store, must-revalidate')
  async icsFeed(@Param('token') token: string, @Res() res: Response) {
    const cleanToken = token.replace(/\.ics$/i, '');
    const body = await this.eventsService.buildIcsFeedByToken(cleanToken);
    res.setHeader('Content-Disposition', 'inline; filename="unity-events.ics"');
    res.send(body);
  }

  // ── Authenticated endpoints ───────────────────────────────────────

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @ApiOperation({ summary: 'Create a calendar event' })
  @RolesDecorator(...EVENT_ROLES)
  @RequirePermission(RbacModule.EVENTS, 'canCreate')
  create(@Body() dto: CreateEventDto, @User() user: AuthTokenPayload) {
    return this.eventsService.create(dto, user);
  }

  @Get('calendar')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @ApiOperation({
    summary: 'List calendar events visible to me in a date range',
  })
  @RolesDecorator(...EVENT_ROLES)
  @RequirePermission(RbacModule.EVENTS, 'canView')
  getCalendar(
    @Query() query: EventsCalendarQueryDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.eventsService.getCalendar(query, user);
  }

  @Get('ics-token')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @ApiOperation({ summary: 'Get or create my ICS subscription token' })
  @RolesDecorator(...EVENT_ROLES)
  @RequirePermission(RbacModule.EVENTS, 'canView')
  getIcsToken(@User() user: AuthTokenPayload) {
    return this.eventsService.getOrCreateIcsToken(user);
  }

  @Post('ics-token/regenerate')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @ApiOperation({ summary: 'Regenerate my ICS subscription token' })
  @RolesDecorator(...EVENT_ROLES)
  @RequirePermission(RbacModule.EVENTS, 'canEdit')
  regenerateIcsToken(@User() user: AuthTokenPayload) {
    return this.eventsService.regenerateIcsToken(user);
  }

  @Delete('ics-token')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @ApiOperation({ summary: 'Revoke my ICS subscription token' })
  @RolesDecorator(...EVENT_ROLES)
  @RequirePermission(RbacModule.EVENTS, 'canEdit')
  revokeIcsToken(@User() user: AuthTokenPayload) {
    return this.eventsService.revokeIcsToken(user);
  }

  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @ApiOperation({ summary: 'Get event detail' })
  @RolesDecorator(...EVENT_ROLES)
  @RequirePermission(RbacModule.EVENTS, 'canView')
  findOne(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.eventsService.findOne(id, user);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @ApiOperation({ summary: 'Update an event' })
  @RolesDecorator(...EVENT_ROLES)
  @RequirePermission(RbacModule.EVENTS, 'canEdit')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateEventDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.eventsService.update(id, dto, user);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @ApiOperation({ summary: 'Soft-delete an event' })
  @RolesDecorator(...EVENT_ROLES)
  @RequirePermission(RbacModule.EVENTS, 'canDelete')
  remove(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.eventsService.remove(id, user);
  }
}
