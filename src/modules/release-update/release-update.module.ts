import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '@modules/user/entities/user.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { Release } from './entities/release.entity';
import { ReleaseRoleTarget } from './entities/release-role-target.entity';
import { ReleaseUpdate } from './entities/release-update.entity';
import { ReleaseUpdateRead } from './entities/release-update-read.entity';
import { ReleaseUpdateService } from './release-update.service';
import { ReleaseUpdateController } from './release-update.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Release,
      ReleaseRoleTarget,
      ReleaseUpdate,
      ReleaseUpdateRead,
      Role,
      User,
      RolePermission,
    ]),
  ],
  providers: [ReleaseUpdateService],
  controllers: [ReleaseUpdateController],
  exports: [ReleaseUpdateService],
})
export class ReleaseUpdateModule {}
