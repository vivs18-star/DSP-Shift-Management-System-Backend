import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Raw, Repository } from 'typeorm';
import { AuthTokenPayload } from '@common/types';
import { User } from '@modules/user/entities/user.entity';
import { UserService } from '@modules/user/user.service';
import { CareAvailabilityService } from '@modules/care-availability/care-availability.service';
import {
  DspApplication,
  DspApplicationStatus,
} from './entities/dsp-application.entity';
import { DspApplicationSelection } from './entities/dsp-application-selection.entity';
import { AuthProvider } from '@modules/user/entities/user.entity';

@Injectable()
export class DspApplicationConvertService {
  constructor(
    @InjectRepository(DspApplication)
    private readonly applicationRepository: Repository<DspApplication>,
    @InjectRepository(DspApplicationSelection)
    private readonly selectionRepository: Repository<DspApplicationSelection>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly userService: UserService,
    private readonly careAvailabilityService: CareAvailabilityService,
  ) {}

  async convert(actor: AuthTokenPayload, applicationId: string) {
    const orgId = actor.org_id!;

    const app = await this.applicationRepository.findOne({
      where: { id: applicationId, orgId },
    });
    if (!app) throw new NotFoundException('Application not found');

    if (app.status === DspApplicationStatus.CONVERTED) {
      throw new ConflictException('Application has already been converted');
    }

    const existingUser = await this.userRepository.findOne({
      where: {
        email: Raw((alias) => `LOWER(${alias}) = :email`, {
          email: app.email.toLowerCase(),
        }),
        deletedAt: IsNull(),
      },
      select: ['id'],
    });

    if (existingUser) {
      throw new ConflictException({
        message: 'A user with this email already exists',
        existingUserId: existingUser.id,
      });
    }

    const stateCounties =
      app.state && app.county
        ? [{ state: app.state, counties: [app.county] }]
        : app.state
          ? [{ state: app.state, counties: [] }]
          : undefined;

    const inviteResult = await this.userService.inviteUser(
      {
        firstName: app.firstName,
        lastName: app.lastName,
        email: app.email,
        phone: app.phone,
        address: app.addressLine1 ?? undefined,
        city: app.city ?? undefined,
        zipCode: app.zip ?? undefined,
        state: app.state ?? undefined,
        county: app.county ?? undefined,
        stateCounties,
        role: 'DSP',
        authProvider: AuthProvider.EMAIL,
      },
      actor,
    );

    const newUserId = inviteResult.id;

    const selections = await this.selectionRepository.find({
      where: { applicationId: app.id },
    });

    try {
      await this.careAvailabilityService.replaceForUser(orgId, newUserId, {
        acceptingNewClients: true,
        emergencyShiftCoverage: app.emergencyShiftCoverage,
        ableToTransport: app.ableToTransport,
        hasOwnVehicle: app.hasOwnVehicle,
        medicationManagement: app.medicationManagement,
        medicalEquipment: app.medicalEquipment,
        pbspSupport: app.pbspSupport,
        oisCertification: app.oisCertification,
        aboutMe: app.aboutMe ?? undefined,
        selections: selections.map((s) => ({
          systemConfigId: s.systemConfigId,
          weekday: s.weekday ?? undefined,
          explanation: s.explanation ?? undefined,
        })),
      });
    } catch {
      // Care availability is non-critical; DSP was still created
    }

    app.status = DspApplicationStatus.CONVERTED;
    app.createdUserId = newUserId;
    await this.applicationRepository.save(app);

    return {
      applicationId: app.id,
      userId: newUserId,
      status: DspApplicationStatus.CONVERTED,
    };
  }
}
