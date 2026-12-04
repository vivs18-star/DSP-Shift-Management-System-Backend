import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Visit } from '@modules/visit/entities/visit.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ShiftMedicalProfessionalVisit } from './entities/shift-medical-professional-visit.entity';
import { ShiftMedicalProfessionalVisitService } from './shift-medical-professional-visit.service';
import { ShiftMedicalProfessionalVisitController } from './shift-medical-professional-visit.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ShiftMedicalProfessionalVisit,
      Visit,
      User,
      RolePermission,
    ]),
  ],
  providers: [ShiftMedicalProfessionalVisitService],
  controllers: [ShiftMedicalProfessionalVisitController],
  exports: [ShiftMedicalProfessionalVisitService],
})
export class ShiftMedicalProfessionalVisitModule {}
