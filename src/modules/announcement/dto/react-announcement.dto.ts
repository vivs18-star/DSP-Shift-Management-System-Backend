import { IsEnum } from 'class-validator';
import { AnnouncementReactionEmoji } from '../entities/announcement-reaction.entity';

export class ReactAnnouncementDto {
  @IsEnum(AnnouncementReactionEmoji)
  emoji: AnnouncementReactionEmoji;
}
