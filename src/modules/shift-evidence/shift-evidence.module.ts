import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ShiftEvidence } from './entities/shift-evidence.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ShiftEvidenceService } from './shift-evidence.service';
import { ShiftEvidenceController } from './shift-evidence.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([ShiftEvidence, Visit, User, RolePermission]),
  ],
  providers: [ShiftEvidenceService],
  controllers: [ShiftEvidenceController],
  exports: [ShiftEvidenceService],
})
export class ShiftEvidenceModule {}
