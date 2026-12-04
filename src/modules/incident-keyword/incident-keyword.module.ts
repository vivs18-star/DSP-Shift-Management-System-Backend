import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { IncidentKeywordScanService } from './incident-keyword-scan.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([SystemConfig, Patient, User]),
    ActionItemModule,
  ],
  providers: [IncidentKeywordScanService],
  exports: [IncidentKeywordScanService],
})
export class IncidentKeywordModule {}
