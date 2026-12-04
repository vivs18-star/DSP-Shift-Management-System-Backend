import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { DspAvailabilityController } from './dsp-availability.controller';
import { DspAvailabilityService } from './dsp-availability.service';
import { DspAvailability } from './entities/dsp-availability.entity';
import { DspAvailabilityDay } from './entities/dsp-availability-day.entity';
import { DspAvailabilityInterval } from './entities/dsp-availability-interval.entity';

import { DspAvailabilityExcludeDate } from './entities/dsp-availability-exclude-date.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DspAvailability,
      DspAvailabilityDay,
      DspAvailabilityInterval,
      DspAvailabilityExcludeDate,
      User,
      RolePermission,
    ]),
  ],
  controllers: [DspAvailabilityController],
  providers: [DspAvailabilityService],
  exports: [DspAvailabilityService],
})
export class DspAvailabilityModule {}
