import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '@modules/user/entities/user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { AdminDashboardLayout } from './entities/admin-dashboard-layout.entity';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Patient,
      CareCoordinator,
      Visit,
      Role,
      RolePermission,
      AdminDashboardLayout,
    ]),
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}
