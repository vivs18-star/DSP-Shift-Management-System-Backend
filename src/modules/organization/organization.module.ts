import { Module } from '@nestjs/common';
import { OrganizationService } from './organization.service';
import { OrganizationController } from './organization.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Organization } from './entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { SystemConfigModule } from '@modules/system-config/system-config.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Organization,
      User,
      RolePermission,
      OrgUser,
      Patient,
    ]),
    ActionItemModule,
    SystemConfigModule,
  ],
  controllers: [OrganizationController],
  providers: [OrganizationService],
  exports: [OrganizationService],
})
export class OrganizationModule {}
