import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RolesService } from './roles.service';
import { RolesController } from './roles.controller';
import { Role } from './entities/role.entity';
import { RolePermission } from './entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { RoleNotificationEmail } from './entities/role-notification-email.entity';
import { RolePermissionHistory } from './entities/role-permission-history.entity';
import { RolePermissionReportScheduler } from './role-permission-report.scheduler';
import { QueryBuilderModule } from '@common/utils/queryBuilder/queryBuilder.module';
import { MailModule } from '@shared/mail/mail.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Role,
      RolePermission,
      User,
      RoleNotificationEmail,
      RolePermissionHistory,
    ]),
    QueryBuilderModule,
    MailModule,
  ],
  controllers: [RolesController],
  providers: [RolesService, RolePermissionReportScheduler],
  exports: [RolesService, RolePermissionReportScheduler, QueryBuilderModule],
})
export class RolesModule {}
