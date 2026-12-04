import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { TagAssignment } from './entities/tag-assignment.entity';
import { TagRole } from './entities/tag-role.entity';
import { Tag } from './entities/tag.entity';
import { TagsController } from './tags.controller';
import { TagsSchedulerService } from './tags.scheduler';
import { TagsService } from './tags.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Tag,
      TagRole,
      TagAssignment,
      OrgUser,
      User,
      Role,
      RolePermission,
      CareCoordinator,
      Patient,
    ]),
  ],
  controllers: [TagsController],
  providers: [TagsService, TagsSchedulerService],
  exports: [TagsService],
})
export class TagsModule {}
