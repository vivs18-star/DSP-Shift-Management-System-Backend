import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createChatAttachmentMulterOptions } from './chat-upload.storage';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import { CreateThreadDto, SendMessageDto } from './dto/create-thread.dto';
import { AddThreadParticipantsDto } from './dto/thread-participants.dto';
import { UpdateChatThreadTagsDto } from './dto/chat-thread-tags.dto';
import { ChatThreadService } from './services/chat-thread.service';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('chat')
export class ChatController {
  constructor(private readonly chatThreadService: ChatThreadService) {}

  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canCreate')
  @Post('threads')

  // create a thread from new chat button
  async createThread(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateThreadDto,
  ) {
    if (!user.org_id || !user.id) {
      throw new UnauthorizedException('Invalid session');
    }
    const data = await this.chatThreadService.create(user, dto);
    return successResponse(data, 'Chat thread created');
  }

  // get all chats for a user
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canView')
  @Get()
  async getMyChats(
    @User() user: AuthTokenPayload,
    @Query('page') page = 1,
    @Query('limit') limit = 20,
    @Query('search') search?: string,
    @Query('archived') archived?: string,
  ) {
    if (!user.org_id || !user.id) {
      throw new UnauthorizedException('Invalid session');
    }

    const searchTrim = typeof search === 'string' ? search.trim() : '';
    const data = await this.chatThreadService.getMyChats(user, {
      page: Number(page) || 1,
      limit: Number(limit) || 20,
      ...(searchTrim !== '' ? { search: searchTrim } : {}),
      archived: archived === 'true',
    });

    return successResponse(data, 'Chats fetched successfully');
  }

  /** Direct 2-party thread between caller and another org user, if any. */
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canView')
  @Get('threads/direct-with/:otherUserId')
  async getDirectThreadWithUser(
    @User() user: AuthTokenPayload,
    @Param('otherUserId') otherUserId: string,
  ) {
    const data = await this.chatThreadService.getExistingDirectThreadIdWithUser(
      user,
      otherUserId,
    );

    return successResponse(data, 'Direct thread lookup complete');
  }

  /** Subchats: direct threads with the same peer, or room threads with the same participants. */
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canView')
  @Get('threads/:threadId/subchats')
  async getSubchatThreads(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
  ) {
    const data = await this.chatThreadService.getSubchatThreadsForThread(
      user,
      threadId,
    );
    return successResponse(data, 'Subchats fetched');
  }

  // mark a thread as read
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canView')
  @Patch('threads/:threadId/read')
  async markThreadRead(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
  ) {
    if (!user.org_id || !user.id) {
      throw new UnauthorizedException('Invalid session');
    }

    await this.chatThreadService.markThreadRead(user, threadId);

    return successResponse(null, 'Thread marked read');
  }

  //sent a message to the thread
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @Post('messages')
  @UseInterceptors(FileInterceptor('file', createChatAttachmentMulterOptions()))
  async sendMessage(
    @User() user: AuthTokenPayload,
    @Body() dto: SendMessageDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const data = await this.chatThreadService.sendMessage(user, dto, file);

    return {
      success: true,
      message: 'Message sent successfully',
      data,
    };
  }

  /**
   * Get messages by thread
   */
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canView')
  @Get('threads/:threadId/messages')
  async getThreadMessages(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
    @Query('page') page = 1,
    @Query('limit') limit = 20,
  ) {
    const data = await this.chatThreadService.getThreadMessages(user, {
      threadId,
      page: Number(page),
      limit: Number(limit),
    });

    return {
      success: true,
      message: 'Messages fetched successfully',
      data,
    };
  }

  // delete a message
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canEdit')
  @Delete('messages/:messageId')
  async deleteMessage(
    @User() user: AuthTokenPayload,
    @Param('messageId') messageId: string,
  ) {
    await this.chatThreadService.deleteMessage(user, messageId);

    return {
      success: true,
      message: 'Message deleted successfully',
    };
  }

  /** Delete all subchat threads for the same peer / participant set. */
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN)
  @RequirePermission(RbacModule.MESSAGES, 'canDelete')
  @Delete('threads/:threadId/conversation')
  async deletePeerConversation(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
  ) {
    const deletedCount = await this.chatThreadService.deletePeerConversation(
      user,
      threadId,
    );

    return {
      success: true,
      message: 'Conversation deleted successfully',
      data: { deletedCount },
    };
  }

  //delete a chat thread
  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN)
  @RequirePermission(RbacModule.MESSAGES, 'canDelete')
  @Delete('threads/:threadId')
  async deleteThread(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
  ) {
    await this.chatThreadService.deleteThread(user, threadId);

    return {
      success: true,
      message: 'Thread deleted successfully',
    };
  }

  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canEdit')
  @Patch('threads/:threadId/archive')
  async archiveThread(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
  ) {
    await this.chatThreadService.archiveThread(user, threadId);
    return successResponse(null, 'Conversation archived');
  }

  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canEdit')
  @Patch('threads/:threadId/unarchive')
  async unarchiveThread(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
  ) {
    await this.chatThreadService.unarchiveThread(user, threadId);
    return successResponse(null, 'Conversation restored');
  }

  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN)
  @RequirePermission(RbacModule.MESSAGES, 'canCreate')
  @Post('threads/:threadId/participants')
  async addThreadParticipants(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
    @Body() dto: AddThreadParticipantsDto,
  ) {
    await this.chatThreadService.addThreadParticipants(
      user,
      threadId,
      dto.userIds,
    );
    return successResponse(null, 'Participants added');
  }

  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canEdit')
  @Delete('threads/:threadId/participants/:userId')
  async removeThreadParticipant(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
    @Param('userId') userId: string,
  ) {
    await this.chatThreadService.removeThreadParticipant(
      user,
      threadId,
      userId,
    );
    return successResponse(null, 'Participant removed');
  }

  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canView')
  @Get('threads/:threadId/tags')
  async getThreadTags(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
  ) {
    const data = await this.chatThreadService.getThreadTags(user, threadId);
    return successResponse(data, 'Thread tags fetched');
  }

  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canView')
  @Get('threads/:threadId/tag-options')
  async getThreadTagOptions(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
  ) {
    const data = await this.chatThreadService.getThreadTagOptions(
      user,
      threadId,
    );
    return successResponse(data, 'Thread tag options fetched');
  }

  @RolesDecorator(Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP, Roles.FAMILY)
  @RequirePermission(RbacModule.MESSAGES, 'canEdit')
  @Patch('threads/:threadId/tags')
  async updateThreadTags(
    @User() user: AuthTokenPayload,
    @Param('threadId') threadId: string,
    @Body() dto: UpdateChatThreadTagsDto,
  ) {
    const data = await this.chatThreadService.updateThreadTags(
      user,
      threadId,
      dto,
    );
    return successResponse(data, 'Thread tags updated');
  }
}
