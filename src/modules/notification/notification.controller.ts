import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { NotificationService } from './notification.service';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import {
  CreateNotificationDTO,
  ListNotificationsDto,
  UpdateNotificationDTO,
} from './dto/index.dto';

@Controller('notification')
@UseGuards(JwtAuthGuard)
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Post()
  createNotification(
    @User() user: AuthTokenPayload,
    @Body() notificationDTO: CreateNotificationDTO,
  ) {
    if (!user.id) {
      throw new NotFoundException('User not found');
    }
    return this.notificationService.saveAndEmitNotification(
      user.id,
      notificationDTO,
    );
  }

  @Get()
  getAllNotifications(
    @User() user: AuthTokenPayload,
    @Query() query: ListNotificationsDto,
  ) {
    if (!user.id) {
      throw new NotFoundException('User not found');
    }
    return this.notificationService.getAllNotifications(user.id, query);
  }

  @Get('unread-count')
  getUnreadCount(@User() user: AuthTokenPayload) {
    if (!user.id) {
      throw new NotFoundException('User not found');
    }
    return this.notificationService.getUnreadCount(user.id);
  }

  @Get('event-groups')
  getEventGroupSummaries(@User() user: AuthTokenPayload) {
    if (!user.id) {
      throw new NotFoundException('User not found');
    }
    return this.notificationService.getEventGroupSummaries(user.id);
  }

  @Get(':lastSync')
  getNotificationsAfterTime(
    @User() user: AuthTokenPayload,
    @Param('lastSync') lastSyncTime: string,
  ) {
    if (!user.id) {
      throw new NotFoundException('User not found');
    }
    return this.notificationService.getNotificationsAfterTime(
      user.id,
      lastSyncTime,
    );
  }

  @Put()
  updateNotificationStatus(
    @User() user: AuthTokenPayload,
    @Body() notificationDTOs: UpdateNotificationDTO[],
  ) {
    if (!user.id) {
      throw new NotFoundException('User not found');
    }
    return this.notificationService.updateNotificationStatus(
      user.id,
      notificationDTOs,
    );
  }

  @Put('mark-as-read')
  markAsRead(@User() user: AuthTokenPayload, @Body() body: { ids?: string[] }) {
    if (!user.id) {
      throw new NotFoundException('User not found');
    }
    return this.notificationService.markAsRead(user.id, body.ids ?? []);
  }

  @Put('mark-all-as-read')
  markAllAsRead(@User() user: AuthTokenPayload) {
    if (!user.id) {
      throw new NotFoundException('User not found');
    }
    return this.notificationService.markAllAsRead(user.id);
  }

  @Put('mark-all-as-cleared')
  markAllAsCleared(@User() user: AuthTokenPayload) {
    if (!user.id) {
      throw new NotFoundException('User not found');
    }
    return this.notificationService.markAllAsCleared(user.id);
  }
}
