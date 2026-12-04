import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Announcement } from './entities/announcement.entity';
import { AnnouncementTarget } from './entities/announcement-target.entity';
import { AnnouncementReaction } from './entities/announcement-reaction.entity';
import { AnnouncementRead } from './entities/announcement-read.entity';
import { AnnouncementComment } from './entities/announcement-comment.entity';
import { User } from '@modules/user/entities/user.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Group } from '@modules/group/entities/group.entity';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { FilesModule } from '@modules/files/files.module';
import { TranslationModule } from '@shared/translation/translation.module';
import { AnnouncementService } from './announcement.service';
import { AnnouncementController } from './announcement.controller';
import { EventsModule } from '@modules/events/events.module';

@Module({
  imports: [
    FilesModule,
    TranslationModule,
    TypeOrmModule.forFeature([
      Announcement,
      AnnouncementTarget,
      AnnouncementReaction,
      AnnouncementRead,
      AnnouncementComment,
      User,
      OrgUser,
      Group,
      GroupMember,
      RolePermission,
    ]),
    forwardRef(() => EventsModule),
  ],
  providers: [AnnouncementService],
  controllers: [AnnouncementController],
  exports: [AnnouncementService],
})
export class AnnouncementModule {}
