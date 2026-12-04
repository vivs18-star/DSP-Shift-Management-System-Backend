import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CalendarEvent } from './entities/event.entity';
import { EventTarget } from './entities/event-target.entity';
import { EventIcsToken } from './entities/event-ics-token.entity';
import { User } from '@modules/user/entities/user.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Group } from '@modules/group/entities/group.entity';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { EventsService } from './events.service';
import { EventsController } from './events.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CalendarEvent,
      EventTarget,
      EventIcsToken,
      User,
      OrgUser,
      Group,
      GroupMember,
      RolePermission,
    ]),
  ],
  providers: [EventsService],
  controllers: [EventsController],
  exports: [EventsService],
})
export class EventsModule {}
