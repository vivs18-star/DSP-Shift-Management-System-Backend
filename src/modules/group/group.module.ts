import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GroupService } from './group.service';
import { GroupController } from './group.controller';
import { Group } from './entities/group.entity';
import { GroupMember } from './entities/group-member.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Group, GroupMember, User, RolePermission]),
  ],
  controllers: [GroupController],
  providers: [GroupService],
  exports: [GroupService],
})
export class GroupModule {}
