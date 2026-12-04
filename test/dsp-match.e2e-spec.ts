/**
 * DSP Match end-to-end verification against the local app DB.
 * Seeds synthetic clients/DSPs/applications tagged with @dsp-match-e2e.test
 * and uses a mocked geocoder with controlled lat/lngs — never real PHI.
 *
 * Run:
 *   npm run test:e2e -- --testPathPatterns=dsp-match --runInBand --forceExit
 */
import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import request from 'supertest';
import { Roles, UserStatus } from '../src/common/constants';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { generateDataSourceOptions } from '../src/config/type-orm/type-orm.config';
import { AddressAutocompleteService } from '../src/modules/address-autocomplete/address-autocomplete.service';
import { DspCareProfile } from '../src/modules/care-availability/entities/dsp-care-profile.entity';
import { DspCareSelection } from '../src/modules/care-availability/entities/dsp-care-selection.entity';
import { DspMatchController } from '../src/modules/dsp-match/dsp-match.controller';
import { DspMatchOfferService } from '../src/modules/dsp-match/dsp-match-offer.service';
import { DspMatchService } from '../src/modules/dsp-match/dsp-match.service';
import { DspMatchMode } from '../src/modules/dsp-match/dto/search-dsp-match.dto';
import {
  DspApplication,
  DspApplicationStatus,
} from '../src/modules/dsp-application/entities/dsp-application.entity';
import { DspApplicationSelection } from '../src/modules/dsp-application/entities/dsp-application-selection.entity';
import { OrgUser } from '../src/modules/org-user/entities/org-user.entity';
import { Patient } from '../src/modules/patient/entities/patient.entity';
import { Role } from '../src/modules/roles/entities/role.entity';
import {
  SystemConfig,
  SystemConfigCategory,
} from '../src/modules/system-config/entities/system-config.entity';
import { AuthProvider, User } from '../src/modules/user/entities/user.entity';

const EMAIL_SUFFIX = '@dsp-match-e2e.test';
const MARKER = 'E2E_DSP_MATCH';

/** Synthetic Portland-area points (deterministic; not real addresses). */
const COORDS = {
  client: { lat: 45.52, lng: -122.68 },
  near: { lat: 45.535, lng: -122.695 }, // ~1.4 mi
  mid: { lat: 45.61, lng: -122.78 }, // ~8 mi
  far: { lat: 45.95, lng: -123.25 }, // ~45 mi
} as const;

const ADDR = {
  client: `${MARKER} Client St, Portland, OR 97201`,
  near: `${MARKER}_NEAR Ave, Portland, OR 97209`,
  mid: `${MARKER}_MID Blvd, Portland, OR 97217`,
  far: `${MARKER}_FAR Rd, Seaside, OR 97138`,
  potential: `${MARKER}_NEAR Ct, Portland, OR 97209`,
} as const;

function geocodeFromAddress(address: string) {
  if (address.includes('Client Street')) {
    // Simulates the geocoder failing on the DSP's spelling of the address.
    throw new Error('Could not locate that address on the map');
  }
  if (address.includes(`${MARKER}_FAR`)) {
    return { ...COORDS.far, address };
  }
  if (address.includes(`${MARKER}_MID`)) {
    return { ...COORDS.mid, address };
  }
  if (address.includes(`${MARKER}_NEAR`)) {
    return { ...COORDS.near, address };
  }
  if (address.includes(MARKER)) {
    return { ...COORDS.client, address };
  }
  return { ...COORDS.client, address };
}

describe('DSP Match (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let service: DspMatchService;

  let userRepo: Repository<User>;
  let orgUserRepo: Repository<OrgUser>;
  let patientRepo: Repository<Patient>;
  let configRepo: Repository<SystemConfig>;
  let profileRepo: Repository<DspCareProfile>;
  let selectionRepo: Repository<DspCareSelection>;
  let appRepo: Repository<DspApplication>;
  let appSelectionRepo: Repository<DspApplicationSelection>;
  let roleRepo: Repository<Role>;

  let orgId: string;
  let dspRoleId: string;
  let miles1to5Id: string;
  let miles6to10Id: string;
  let emergency1to5Id: string;
  let emergencyGt15Id: string;
  let clientId: string;

  const ids = {
    nearAccepting: '',
    midAccepting: '',
    nearNotAccepting: '',
    nearEmergency: '',
    farEmergency: '',
    potentialNear: '',
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot(generateDataSourceOptions()),
        TypeOrmModule.forFeature([
          Patient,
          User,
          DspCareProfile,
          DspApplication,
          DspCareSelection,
          DspApplicationSelection,
          OrgUser,
          SystemConfig,
          Role,
        ]),
      ],
      controllers: [DspMatchController],
      providers: [
        DspMatchService,
        {
          provide: AddressAutocompleteService,
          useValue: {
            geocode: jest.fn((address: string) => {
              const coords = geocodeFromAddress(address);
              return Promise.resolve({
                address: coords.address,
                latitude: coords.lat,
                longitude: coords.lng,
                state: 'Oregon',
                county: address.includes('Seaside') ? 'Clatsop' : 'Multnomah',
              });
            }),
          },
        },
        {
          provide: DspMatchOfferService,
          useValue: {
            recordMissedMatches: jest.fn(),
            buildSearchKey: jest.fn(() => 'e2e-search-key'),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: {
          switchToHttp: () => {
            getRequest: () => {
              user?: { id: string; org_id: string; role: string };
            };
          };
        }) => {
          const req = context.switchToHttp().getRequest();
          req.user = {
            id: 'admin-e2e',
            org_id: orgId,
            role: Roles.ADMIN,
          };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    service = moduleFixture.get(DspMatchService);
    userRepo = dataSource.getRepository(User);
    orgUserRepo = dataSource.getRepository(OrgUser);
    patientRepo = dataSource.getRepository(Patient);
    configRepo = dataSource.getRepository(SystemConfig);
    profileRepo = dataSource.getRepository(DspCareProfile);
    selectionRepo = dataSource.getRepository(DspCareSelection);
    appRepo = dataSource.getRepository(DspApplication);
    appSelectionRepo = dataSource.getRepository(DspApplicationSelection);
    roleRepo = dataSource.getRepository(Role);

    const orgRow = await dataSource.query(
      `SELECT id FROM organizations ORDER BY created_at ASC LIMIT 1`,
    );
    orgId = orgRow[0]?.id;
    if (!orgId) {
      throw new Error('No organization found in local DB for DSP Match e2e');
    }

    const dspRole = await roleRepo.findOne({ where: { slug: Roles.DSP } });
    if (!dspRole) {
      throw new Error('DSP role missing in local DB');
    }
    dspRoleId = dspRole.id;

    // Patch guard org after orgId is known
    const jwtGuard = moduleFixture.get(JwtAuthGuard);
    jwtGuard.canActivate = (context: {
      switchToHttp: () => {
        getRequest: () => {
          user?: { id: string; org_id: string; role: string };
        };
      };
    }) => {
      const req = context.switchToHttp().getRequest();
      req.user = {
        id: 'admin-e2e',
        org_id: orgId,
        role: Roles.ADMIN,
      };
      return true;
    };
  }, 90_000);

  afterAll(async () => {
    await cleanupSeed();
    if (app) await app.close();
  });

  beforeEach(async () => {
    await cleanupSeed();

    const miles1to5 = await configRepo.findOne({
      where: {
        orgId,
        category: SystemConfigCategory.CARE_MILES,
        label: '1-5',
      },
    });
    const miles6to10 = await configRepo.findOne({
      where: {
        orgId,
        category: SystemConfigCategory.CARE_MILES,
        label: '6-10',
      },
    });
    const emergency1to5 = await configRepo.findOne({
      where: {
        orgId,
        category: SystemConfigCategory.CARE_EMERGENCY_DISTANCE,
        label: '1-5',
      },
    });
    const emergencyGt15 = await configRepo.findOne({
      where: {
        orgId,
        category: SystemConfigCategory.CARE_EMERGENCY_DISTANCE,
        label: 'Greater Than 15',
      },
    });
    if (!miles1to5 || !miles6to10 || !emergency1to5 || !emergencyGt15) {
      throw new Error('CARE_MILES / CARE_EMERGENCY_DISTANCE seeds missing');
    }
    miles1to5Id = miles1to5.id;
    miles6to10Id = miles6to10.id;
    emergency1to5Id = emergency1to5.id;
    emergencyGt15Id = emergencyGt15.id;

    const client = await patientRepo.save(
      patientRepo.create({
        orgId,
        firstName: MARKER,
        lastName: 'Client',
        phone: '5550000001',
        address: ADDR.client,
        county: 'Multnomah',
        patientLatitude: COORDS.client.lat,
        patientLongitude: COORDS.client.lng,
      }),
    );
    clientId = client.id;

    ids.nearAccepting = await seedDsp({
      email: `near.accepting${EMAIL_SUFFIX}`,
      lastName: 'NearAccepting',
      address: ADDR.near,
      county: 'Multnomah',
      acceptingNewClients: true,
      emergencyShiftCoverage: false,
      milesConfigId: miles1to5Id,
    });
    ids.midAccepting = await seedDsp({
      email: `mid.accepting${EMAIL_SUFFIX}`,
      lastName: 'MidAccepting',
      address: ADDR.mid,
      county: 'Multnomah',
      acceptingNewClients: true,
      emergencyShiftCoverage: false,
      milesConfigId: miles6to10Id,
    });
    ids.nearNotAccepting = await seedDsp({
      email: `near.notaccepting${EMAIL_SUFFIX}`,
      lastName: 'NearNotAccepting',
      address: ADDR.near,
      county: 'Multnomah',
      acceptingNewClients: false,
      emergencyShiftCoverage: true,
      milesConfigId: miles1to5Id,
      emergencyConfigId: emergency1to5Id,
    });
    ids.nearEmergency = await seedDsp({
      email: `near.emergency${EMAIL_SUFFIX}`,
      lastName: 'NearEmergency',
      address: ADDR.near,
      county: 'Multnomah',
      acceptingNewClients: false,
      emergencyShiftCoverage: true,
      milesConfigId: miles1to5Id,
      emergencyConfigId: emergency1to5Id,
    });
    ids.farEmergency = await seedDsp({
      email: `far.emergency${EMAIL_SUFFIX}`,
      lastName: 'FarEmergency',
      address: ADDR.far,
      county: 'Clatsop',
      acceptingNewClients: false,
      emergencyShiftCoverage: true,
      milesConfigId: miles1to5Id,
      emergencyConfigId: emergencyGt15Id,
    });

    const potential = await appRepo.save(
      appRepo.create({
        orgId,
        firstName: MARKER,
        lastName: 'PotentialNear',
        email: `potential.near${EMAIL_SUFFIX}`,
        phone: '5550000099',
        addressLine1: ADDR.potential,
        city: 'Portland',
        state: 'OR',
        zip: '97209',
        county: 'Multnomah',
        emergencyShiftCoverage: true,
        signatureName: `${MARKER} Potential`,
        signedAt: new Date(),
        submittedAt: new Date(),
        status: DspApplicationStatus.NEW,
      }),
    );
    ids.potentialNear = potential.id;
    await appSelectionRepo.save([
      appSelectionRepo.create({
        applicationId: potential.id,
        systemConfigId: miles1to5Id,
      }),
      appSelectionRepo.create({
        applicationId: potential.id,
        systemConfigId: emergency1to5Id,
      }),
    ]);
  });

  afterEach(async () => {
    await cleanupSeed();
  });

  async function cleanupSeed() {
    if (!dataSource?.isInitialized) return;

    await dataSource.query(
      `DELETE FROM dsp_application_selections
       WHERE application_id IN (
         SELECT id FROM dsp_applications WHERE email LIKE $1
       )`,
      [`%${EMAIL_SUFFIX}`],
    );
    await dataSource.query(`DELETE FROM dsp_applications WHERE email LIKE $1`, [
      `%${EMAIL_SUFFIX}`,
    ]);
    await dataSource.query(
      `DELETE FROM dsp_care_selections
       WHERE profile_id IN (
         SELECT p.id FROM dsp_care_profiles p
         JOIN users u ON u.id = p.user_id
         WHERE u.email LIKE $1
       )`,
      [`%${EMAIL_SUFFIX}`],
    );
    await dataSource.query(
      `DELETE FROM dsp_care_profiles
       WHERE user_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      [`%${EMAIL_SUFFIX}`],
    );
    await dataSource.query(
      `DELETE FROM org_users
       WHERE user_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      [`%${EMAIL_SUFFIX}`],
    );
    await dataSource.query(`DELETE FROM users WHERE email LIKE $1`, [
      `%${EMAIL_SUFFIX}`,
    ]);
    await dataSource.query(
      `DELETE FROM patients
       WHERE first_name = $1 AND last_name = 'Client'`,
      [MARKER],
    );
  }

  async function seedDsp(input: {
    email: string;
    lastName: string;
    address: string;
    county: string;
    acceptingNewClients: boolean;
    emergencyShiftCoverage: boolean;
    milesConfigId: string;
    emergencyConfigId?: string;
  }): Promise<string> {
    const dsp = await userRepo.save(
      userRepo.create({
        firstName: MARKER,
        lastName: input.lastName,
        email: input.email,
        phone: '5550000100',
        address: input.address,
        city: 'Portland',
        state: 'OR',
        zipCode: '97209',
        county: input.county,
        stateCounties: [{ state: 'Oregon', counties: [input.county] }],
        roleId: dspRoleId,
        status: UserStatus.ACTIVE,
        authProvider: AuthProvider.EMAIL,
        password: 'unused-e2e-hash',
      }),
    );
    await orgUserRepo.save(
      orgUserRepo.create({
        userId: dsp.id,
        orgId,
      }),
    );
    const profile = await profileRepo.save(
      profileRepo.create({
        orgId,
        userId: dsp.id,
        acceptingNewClients: input.acceptingNewClients,
        emergencyShiftCoverage: input.emergencyShiftCoverage,
      }),
    );
    await selectionRepo.save(
      selectionRepo.create({
        profileId: profile.id,
        systemConfigId: input.milesConfigId,
      }),
    );
    if (input.emergencyConfigId) {
      await selectionRepo.save(
        selectionRepo.create({
          profileId: profile.id,
          systemConfigId: input.emergencyConfigId,
        }),
      );
    }
    return dsp.id;
  }

  it('NORMAL match returns nearby accepting DSPs + potential, excludes non-accepting', async () => {
    const result = await service.search(orgId, {
      mode: DspMatchMode.NORMAL,
      address: ADDR.client,
      county: 'Multnomah',
      latitude: COORDS.client.lat,
      longitude: COORDS.client.lng,
      clientId,
    });

    const resultIds = result.results.map((r) => r.id);
    expect(result.mode).toBe(DspMatchMode.NORMAL);
    expect(result.clientId).toBe(clientId);
    expect(resultIds).toContain(ids.nearAccepting);
    expect(resultIds).toContain(ids.potentialNear);
    expect(resultIds).not.toContain(ids.nearNotAccepting);
    expect(resultIds).not.toContain(ids.nearEmergency);
    expect(resultIds).not.toContain(ids.farEmergency);

    const near = result.results.find((r) => r.id === ids.nearAccepting);
    expect(near?.sourceType).toBe('DSP');
    expect(near?.distanceMiles).toBeLessThanOrEqual(5);
    expect(near?.matchedCriteria).toEqual(
      expect.arrayContaining([
        'acceptingNewClients',
        'serviceArea',
        'distance',
      ]),
    );
  });

  it('NORMAL match includes mid-range DSP when CARE_MILES covers distance', async () => {
    const result = await service.search(orgId, {
      mode: DspMatchMode.NORMAL,
      address: ADDR.client,
      latitude: COORDS.client.lat,
      longitude: COORDS.client.lng,
    });

    expect(result.results.map((r) => r.id)).toContain(ids.midAccepting);
    const mid = result.results.find((r) => r.id === ids.midAccepting);
    expect(mid?.distanceMiles).toBeGreaterThan(5);
    expect(mid?.distanceMiles).toBeLessThanOrEqual(10);
  });

  it('EMERGENCY match uses emergency flags/distance and county filter', async () => {
    const result = await service.search(orgId, {
      mode: DspMatchMode.EMERGENCY,
      address: ADDR.client,
      county: 'Multnomah',
      latitude: COORDS.client.lat,
      longitude: COORDS.client.lng,
    });

    const resultIds = result.results.map((r) => r.id);
    expect(result.mode).toBe(DspMatchMode.EMERGENCY);
    expect(resultIds).toContain(ids.nearEmergency);
    expect(resultIds).toContain(ids.nearNotAccepting);
    expect(resultIds).toContain(ids.potentialNear);
    expect(resultIds).not.toContain(ids.nearAccepting);
    expect(resultIds).not.toContain(ids.midAccepting);
    expect(resultIds).not.toContain(ids.farEmergency);

    const emergency = result.results.find((r) => r.id === ids.nearEmergency);
    expect(emergency?.matchedCriteria).toEqual(
      expect.arrayContaining([
        'emergencyShiftCoverage',
        'emergencyDistance',
        'serviceArea',
        'distance',
      ]),
    );
  });

  it('EMERGENCY without county includes far DSP with Greater Than 15', async () => {
    const result = await service.search(orgId, {
      mode: DspMatchMode.EMERGENCY,
      address: ADDR.client,
      latitude: COORDS.client.lat,
      longitude: COORDS.client.lng,
    });

    expect(result.results.map((r) => r.id)).toContain(ids.farEmergency);
    const far = result.results.find((r) => r.id === ids.farEmergency);
    expect(far?.distanceMiles).toBeGreaterThan(15);
    expect(far?.distanceLabel).toBe('Greater Than 15');
  });

  it('NORMAL match includes a DSP at the identical address (0 mi) even when its own geocode fails (#1145)', async () => {
    const sameAddressId = await seedDsp({
      email: `same.address${EMAIL_SUFFIX}`,
      lastName: 'SameAddress',
      address: `${MARKER} Client Street, Portland, Oregon 97201`,
      county: 'Multnomah',
      acceptingNewClients: true,
      emergencyShiftCoverage: false,
      milesConfigId: miles1to5Id,
    });

    const result = await service.search(orgId, {
      mode: DspMatchMode.NORMAL,
      address: ADDR.client,
      county: 'Multnomah',
      latitude: COORDS.client.lat,
      longitude: COORDS.client.lng,
    });

    const same = result.results.find((r) => r.id === sameAddressId);
    expect(same).toBeDefined();
    expect(same?.distanceMiles).toBe(0);
    // Miles limiter still applies to everyone else.
    expect(result.results.map((r) => r.id)).not.toContain(ids.farEmergency);
  });

  it('NORMAL match county filter excludes DSPs who do not serve that county', async () => {
    const result = await service.search(orgId, {
      mode: DspMatchMode.NORMAL,
      address: ADDR.client,
      county: 'Clatsop',
      latitude: COORDS.client.lat,
      longitude: COORDS.client.lng,
    });

    const resultIds = result.results.map((r) => r.id);
    expect(resultIds).not.toContain(ids.nearAccepting);
    expect(resultIds).not.toContain(ids.midAccepting);
  });

  it('uses stored client lat/lng when searching by clientId without coords', async () => {
    const result = await service.search(orgId, {
      mode: DspMatchMode.NORMAL,
      address: ADDR.client,
      clientId,
      county: 'Multnomah',
    });

    expect(result.latitude).toBeCloseTo(COORDS.client.lat, 4);
    expect(result.longitude).toBeCloseTo(COORDS.client.lng, 4);
    expect(result.results.map((r) => r.id)).toContain(ids.nearAccepting);
  });

  it('HTTP POST /dsp-match/search works for NORMAL and EMERGENCY', async () => {
    const normal = await request(app.getHttpServer())
      .post('/dsp-match/search')
      .send({
        mode: 'NORMAL',
        address: ADDR.client,
        county: 'Multnomah',
        latitude: COORDS.client.lat,
        longitude: COORDS.client.lng,
        clientId,
      })
      .expect(201);

    const normalResults =
      normal.body?.data?.results ?? normal.body?.results ?? [];
    const normalIds = normalResults.map((r: { id: string }) => r.id);
    expect(normalIds).toContain(ids.nearAccepting);
    expect(normalIds).toContain(ids.potentialNear);

    const emergency = await request(app.getHttpServer())
      .post('/dsp-match/search')
      .send({
        mode: 'EMERGENCY',
        address: ADDR.client,
        county: 'Multnomah',
        latitude: COORDS.client.lat,
        longitude: COORDS.client.lng,
      })
      .expect(201);

    const emergencyResults =
      emergency.body?.data?.results ?? emergency.body?.results ?? [];
    const emergencyIds = emergencyResults.map((r: { id: string }) => r.id);
    expect(emergencyIds).toContain(ids.nearEmergency);
    expect(emergencyIds).not.toContain(ids.nearAccepting);
  });
});
