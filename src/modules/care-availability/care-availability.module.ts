import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '@modules/user/entities/user.entity';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';
import { CareAvailabilityService } from './care-availability.service';
import { DspCareProfile } from './entities/dsp-care-profile.entity';
import { DspCareSelection } from './entities/dsp-care-selection.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DspCareProfile,
      DspCareSelection,
      User,
      SystemConfig,
    ]),
  ],
  providers: [CareAvailabilityService],
  exports: [TypeOrmModule, CareAvailabilityService],
})
export class CareAvailabilityModule {}
