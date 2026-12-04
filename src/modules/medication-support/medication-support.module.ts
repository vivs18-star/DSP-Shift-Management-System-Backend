import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IJwtOptions } from '@common/types';
import { jwtConfig } from '@config/jwt.config';
import { Patient } from '@modules/patient/entities/patient.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { MedicationSupportAdminController } from './medication-support-admin.controller';
import { MedicationSupportPublicController } from './medication-support-public.controller';
import { MedicationSupportService } from './medication-support.service';
import { MedicationLogEntry } from './entities/medication-log-entry.entity';
import { MedSupportSessionGuard } from './med-support-session.guard';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Patient,
      MedicationLogEntry,
      Visit,
      User,
      RolePermission,
    ]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        const opts = configService.get<IJwtOptions>('jwt');
        return jwtConfig(opts);
      },
      inject: [ConfigService],
    }),
  ],
  controllers: [
    MedicationSupportAdminController,
    MedicationSupportPublicController,
  ],
  providers: [MedicationSupportService, MedSupportSessionGuard],
  exports: [MedicationSupportService],
})
export class MedicationSupportModule {}
