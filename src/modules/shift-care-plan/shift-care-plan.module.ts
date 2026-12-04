import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ShiftCarePlanSnapshot } from './entities/shift-care-plan-snapshot.entity';
import { ShiftCarePlanItem } from './entities/shift-care-plan-item.entity';
import { ShiftCarePlanItemAudit } from './entities/shift-care-plan-item-audit.entity';
import { ShiftCarePlanService } from './shift-care-plan.service';
import { ShiftCarePlanController } from './shift-care-plan.controller';
import { Visit } from '@modules/visit/entities/visit.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { AiAssistModule } from '@modules/ai-assist/ai-assist.module';
import { IncidentKeywordModule } from '@modules/incident-keyword/incident-keyword.module';
import { ShiftMedicalProfessionalVisitModule } from '@modules/shift-medical-professional-visit/shift-medical-professional-visit.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ShiftCarePlanSnapshot,
      ShiftCarePlanItem,
      ShiftCarePlanItemAudit,
      Visit,
      User,
      RolePermission,
    ]),
    ActionItemModule,
    AiAssistModule,
    IncidentKeywordModule,
    ShiftMedicalProfessionalVisitModule,
  ],
  providers: [ShiftCarePlanService],
  controllers: [ShiftCarePlanController],
  exports: [ShiftCarePlanService],
})
export class ShiftCarePlanModule {}
