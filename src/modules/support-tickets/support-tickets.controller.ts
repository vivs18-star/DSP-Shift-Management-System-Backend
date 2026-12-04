import {
  Body,
  Controller,
  Delete,
  Get,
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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { SystemAdminGuard } from '@common/guards/system-admin.guard';
import type { AuthTokenPayload } from '@common/types';
import { createAdminFilesMulterOptions } from '@modules/files/admin-files-upload.storage';
import { FilesService } from '@modules/files/files.service';
import { AssignSupportTicketDto } from './dto/assign-support-ticket.dto';
import { AddSupportTicketAttachmentsDto } from './dto/add-support-ticket-attachments.dto';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { CreateSupportTicketInternalNoteDto } from './dto/create-support-ticket-internal-note.dto';
import { CreateSupportTicketMessageDto } from './dto/create-support-ticket-message.dto';
import { ListSupportTicketsDto } from './dto/list-support-tickets.dto';
import { UpdateSupportTicketDto } from './dto/update-support-ticket.dto';
import { SupportTicketsService } from './support-tickets.service';

@ApiTags('Technical Support')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('support-tickets')
export class SupportTicketsController {
  constructor(
    private readonly supportTicketsService: SupportTicketsService,
    private readonly filesService: FilesService,
  ) {}

  @Post()
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
    Roles.FAMILY,
  )
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canCreate')
  create(@User() user: AuthTokenPayload, @Body() dto: CreateSupportTicketDto) {
    return this.supportTicketsService.create(user, dto);
  }

  @Get()
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  findAll(@User() user: AuthTokenPayload, @Query() dto: ListSupportTicketsDto) {
    return this.supportTicketsService.findAll(user, dto);
  }

  @Get('assignees')
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN)
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  getAssignees(@User() user: AuthTokenPayload) {
    return this.supportTicketsService.getAssignees(user);
  }

  @Get('requesters')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  getRequesters(@User() user: AuthTokenPayload) {
    return this.supportTicketsService.getRequesters(user);
  }

  @Get(':id')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  findOne(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.supportTicketsService.findOneDetail(id, user);
  }

  @Get(':id/help-chat')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  getHelpChatTranscript(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.supportTicketsService.getHelpChatTranscript(id, user);
  }

  @Patch(':id')
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN)
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  update(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() dto: UpdateSupportTicketDto,
  ) {
    return this.supportTicketsService.update(id, user, dto);
  }

  @Patch(':id/assign')
  @UseGuards(SystemAdminGuard)
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN)
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canEdit')
  assign(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() dto: AssignSupportTicketDto,
  ) {
    return this.supportTicketsService.assign(id, user, dto);
  }

  @Post(':id/claim')
  @UseGuards(SystemAdminGuard)
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN)
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canEdit')
  claim(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.supportTicketsService.claim(id, user);
  }

  @Post(':id/messages')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  addMessage(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() dto: CreateSupportTicketMessageDto,
  ) {
    return this.supportTicketsService.addMessage(id, user, dto);
  }

  @Post(':id/internal-notes')
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN)
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canEdit')
  addInternalNote(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() dto: CreateSupportTicketInternalNoteDto,
  ) {
    return this.supportTicketsService.addInternalNote(id, user, dto);
  }

  @Post(':id/attachments')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canCreate')
  @UseInterceptors(
    FilesInterceptor('files', 10, createAdminFilesMulterOptions()),
  )
  addAttachments(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @UploadedFiles() files: Array<Express.Multer.File>,
    @Body() dto: AddSupportTicketAttachmentsDto,
  ) {
    return this.supportTicketsService.addAttachments(
      id,
      user,
      files ?? [],
      dto,
    );
  }

  @Get(':id/attachments/:attachmentId/download')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  async downloadAttachment(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const record = await this.supportTicketsService.resolveAttachmentDownload(
      id,
      attachmentId,
      user,
    );
    await this.filesService.streamFileToResponse(record, res);
  }

  @Delete(':id/attachments/:attachmentId')
  @RolesDecorator(
    Roles.SUPERADMIN,
    Roles.ADMIN,
    Roles.DSP,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.SUPPORT_TICKETS, 'canView')
  removeAttachment(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.supportTicketsService.removeAttachment(id, attachmentId, user);
  }
}
