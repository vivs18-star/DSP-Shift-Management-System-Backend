import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ActionItem } from '@modules/action-item/entities/action-item.entity';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { ShiftBehaviorReportService } from './shift-behavior-report.service';
import { ShiftBehaviorReportController } from './shift-behavior-report.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Visit,
      Patient,
      User,
      RolePermission,
      ActionItem,
    ]),
    ActionItemModule,
  ],
  providers: [ShiftBehaviorReportService],
  controllers: [ShiftBehaviorReportController],
})
export class ShiftBehaviorReportModule {}
