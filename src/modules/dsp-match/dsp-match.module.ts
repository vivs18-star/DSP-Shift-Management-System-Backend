import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '@shared/mail/mail.module';
import { AddressAutocompleteModule } from '@modules/address-autocomplete/address-autocomplete.module';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { DspCareProfile } from '@modules/care-availability/entities/dsp-care-profile.entity';
import { DspCareSelection } from '@modules/care-availability/entities/dsp-care-selection.entity';
import { DspApplication } from '@modules/dsp-application/entities/dsp-application.entity';
import { DspApplicationSelection } from '@modules/dsp-application/entities/dsp-application-selection.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { DspMatchController } from './dsp-match.controller';
import { DspMatchOfferController } from './dsp-match-offer.controller';
import { DspMatchOfferService } from './dsp-match-offer.service';
import { DspMatchService } from './dsp-match.service';
import { DspMatchMissedEvent } from './entities/dsp-match-missed-event.entity';
import { DspMatchOfferSnooze } from './entities/dsp-match-offer-snooze.entity';
import { DspMatchOfferToken } from './entities/dsp-match-offer-token.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Patient,
      User,
      DspCareProfile,
      DspCareSelection,
      DspApplication,
      DspApplicationSelection,
      RolePermission,
      DspMatchMissedEvent,
      DspMatchOfferSnooze,
      DspMatchOfferToken,
    ]),
    AddressAutocompleteModule,
    MailModule,
  ],
  controllers: [DspMatchController, DspMatchOfferController],
  providers: [DspMatchService, DspMatchOfferService],
})
export class DspMatchModule {}
