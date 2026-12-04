import { UserStatus } from '@common/constants';
import { AuthTokenPayload } from '@common/types';
import { Role } from '@modules/roles/entities/role.entity';
import {
  USER_EMAIL_DUPLICATE_MESSAGE,
  USER_PHONE_DUPLICATE_MESSAGE,
  UserService,
} from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { AuthProvider, User } from './entities/user.entity';

describe('UserService', () => {
  let service: UserService;
  let userRepository: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    restore: jest.Mock;
    update: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let phoneQueryBuilder: {
    innerJoin: jest.Mock;
    where: jest.Mock;
    andWhere: jest.Mock;
    select: jest.Mock;
    getOne: jest.Mock;
  };
  let roleRepository: { findOne: jest.Mock };
  let userOrgRepository: { findOne: jest.Mock; save: jest.Mock };
  let caregiverPatientRepository: {
    save: jest.Mock;
    findOne: jest.Mock;
    find: jest.Mock;
  };
  let patientRepository: {
    createQueryBuilder: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let responsiblePartyPatientRepository: { save: jest.Mock };
  let visitRepository: { createQueryBuilder: jest.Mock };
  let activityLogger: { success: jest.Mock; failure: jest.Mock };
  let mailService: { sendInviteMail: jest.Mock };
  let notificationService: { saveAndEmitNotification: jest.Mock };
  let userCertificationLicenseRepository: {
    findOne: jest.Mock;
    save: jest.Mock;
  };
  let userContinuingEducationRepository: {
    findOne: jest.Mock;
    save: jest.Mock;
  };
  let fileRecordRepository: { findOne: jest.Mock; save: jest.Mock };
  let queryBuilderService: Record<string, never>;
  let eventEmitter: { emit: jest.Mock };

  const actor = {
    id: 'actor-user-id',
    org_id: 'org-id',
    role: 'ADMIN',
    role_id: 'admin-role-id',
    email: 'admin@example.com',
  } as AuthTokenPayload;

  const role = {
    id: 'role-id',
    slug: 'DSP',
    name: 'DSP',
  } as Role;

  const createUserDto: CreateUserDto = {
    firstName: 'Jane',
    lastName: 'DSP',
    email: 'Jane@Example.com ',
    phone: '+1-123-456-7890',
    authProvider: AuthProvider.EMAIL,
    role: 'DSP',
    clientIds: ['client-id'],
    address: '123 Main St',
    city: 'Oklahoma City',
    zipCode: '73109',
    state: 'Oklahoma',
    county: 'Oklahoma',
    stateCounties: [{ state: 'Oklahoma', counties: ['Oklahoma'] }],
    gender: 'FEMALE',
    dateOfBirth: '1990-01-01',
  };
  const normalizedEmail = 'jane@example.com';

  beforeEach(() => {
    process.env.FRONTEND_BASE_URL = 'https://app.example.com';

    phoneQueryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };

    userRepository = {
      findOne: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      restore: jest.fn(),
      update: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(phoneQueryBuilder),
    };
    roleRepository = { findOne: jest.fn() };
    userOrgRepository = {
      findOne: jest
        .fn()
        .mockResolvedValue({ userId: actor.id, orgId: actor.org_id }),
      find: jest
        .fn()
        .mockResolvedValue([{ userId: actor.id, orgId: actor.org_id }]),
      save: jest.fn(),
    };
    caregiverPatientRepository = {
      save: jest.fn(),
      findOne: jest.fn().mockResolvedValue({ id: 'existing-unity-admin-link' }),
      find: jest.fn(),
    };
    patientRepository = {
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({ id: 'unity-admin-id' }),
      }),
      create: jest.fn((row: Record<string, unknown>) => row),
      save: jest.fn(),
    };
    responsiblePartyPatientRepository = { save: jest.fn() };
    visitRepository = { createQueryBuilder: jest.fn() };
    activityLogger = { success: jest.fn(), failure: jest.fn() };
    mailService = { sendInviteMail: jest.fn() };
    notificationService = { saveAndEmitNotification: jest.fn() };
    userCertificationLicenseRepository = {
      findOne: jest.fn(),
      save: jest.fn(),
    };
    userContinuingEducationRepository = { findOne: jest.fn(), save: jest.fn() };
    fileRecordRepository = { findOne: jest.fn(), save: jest.fn() };
    queryBuilderService = {};
    eventEmitter = { emit: jest.fn() };
    const filesService = {} as never;

    service = new UserService(
      userRepository as never,
      roleRepository as never,
      userOrgRepository as never,
      caregiverPatientRepository as never,
      patientRepository as never,
      responsiblePartyPatientRepository as never,
      visitRepository as never,
      userCertificationLicenseRepository as never,
      userContinuingEducationRepository as never,
      fileRecordRepository as never,
      activityLogger as never,
      mailService as never,
      notificationService as never,
      queryBuilderService as never,
      eventEmitter as never,
      filesService,
      {} as never,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('rejects creating a user when an active email already exists', async () => {
    userRepository.findOne.mockResolvedValue({ id: 'existing-user-id' });

    await expect(service.create(createUserDto, actor)).rejects.toThrow(
      'User already exists',
    );

    expect(userRepository.findOne).toHaveBeenCalledWith({
      where: {
        email: expect.any(Object),
        deletedAt: expect.any(Object),
      },
    });
    expect(activityLogger.failure).toHaveBeenCalled();
    expect(userRepository.save).not.toHaveBeenCalled();
  });

  it('rejects inviting a user when an active email already exists', async () => {
    userRepository.findOne.mockResolvedValue({ id: 'existing-user-id' });

    await expect(service.inviteUser(createUserDto, actor)).rejects.toThrow(
      'User already exists',
    );

    expect(userRepository.findOne).toHaveBeenCalledWith({
      where: {
        email: expect.any(Object),
        deletedAt: expect.any(Object),
      },
    });
    expect(activityLogger.failure).toHaveBeenCalled();
    expect(userRepository.save).not.toHaveBeenCalled();
  });

  it('creates a new invited user when only a soft-deleted email match exists', async () => {
    const newUserPayload = {
      firstName: createUserDto.firstName,
      lastName: createUserDto.lastName,
      email: normalizedEmail,
      authProvider: createUserDto.authProvider,
      roleId: role.id,
      status: UserStatus.INVITED,
      createdBy: actor.id,
      updatedBy: actor.id,
    } as Partial<User>;
    const savedUser = {
      ...newUserPayload,
      id: 'new-user-id',
      role,
    } as User;

    userRepository.findOne.mockResolvedValue(null);
    roleRepository.findOne.mockResolvedValue(role);
    userRepository.create.mockReturnValue(newUserPayload);
    userRepository.save.mockResolvedValue(savedUser);

    const result = await service.inviteUser(createUserDto, actor);

    expect(userRepository.findOne).toHaveBeenCalledTimes(1);
    expect(userRepository.findOne).toHaveBeenCalledWith({
      where: {
        email: expect.any(Object),
        deletedAt: expect.any(Object),
      },
    });
    expect(userRepository.restore).not.toHaveBeenCalled();
    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: normalizedEmail,
        roleId: role.id,
        status: UserStatus.INVITED,
      }),
    );
    expect(userRepository.save).toHaveBeenCalledWith(newUserPayload);
    expect(userRepository.update).toHaveBeenCalledWith(savedUser.id, {
      resetPassToken: expect.any(String),
    });
    expect(mailService.sendInviteMail).toHaveBeenCalledWith(
      normalizedEmail,
      expect.any(String),
      role.name,
      expect.any(String),
      expect.stringContaining('/set-password/'),
    );
    expect(caregiverPatientRepository.save).toHaveBeenCalledWith([
      { userId: savedUser.id, clientId: 'client-id' },
    ]);
    expect(patientRepository.createQueryBuilder).toHaveBeenCalled();
    expect(userOrgRepository.save).toHaveBeenCalledWith({
      orgId: actor.org_id,
      userId: savedUser.id,
    });
    expect(result.id).toBe(savedUser.id);
  });

  it('assigns the Unity Admin client when inviting a DSP without that link', async () => {
    const newUserPayload = {
      firstName: createUserDto.firstName,
      lastName: createUserDto.lastName,
      email: normalizedEmail,
      roleId: role.id,
      status: UserStatus.INVITED,
    } as Partial<User>;
    const savedUser = {
      ...newUserPayload,
      id: 'new-dsp-id',
      role,
    } as User;

    userRepository.findOne.mockResolvedValue(null);
    roleRepository.findOne.mockResolvedValue(role);
    userRepository.create.mockReturnValue(newUserPayload);
    userRepository.save.mockResolvedValue(savedUser);
    caregiverPatientRepository.findOne.mockResolvedValue(null);

    await service.inviteUser(createUserDto, actor);

    expect(caregiverPatientRepository.save).toHaveBeenCalledWith({
      userId: savedUser.id,
      clientId: 'unity-admin-id',
    });
  });

  it('rejects creating a DSP when the phone is already assigned to another DSP', async () => {
    userRepository.findOne.mockResolvedValue(null);
    roleRepository.findOne.mockResolvedValue(role);
    phoneQueryBuilder.getOne.mockResolvedValue({ id: 'other-dsp-id' });

    await expect(service.create(createUserDto, actor)).rejects.toThrow(
      USER_PHONE_DUPLICATE_MESSAGE,
    );

    expect(userRepository.save).not.toHaveBeenCalled();
  });

  it('rejects inviting a DSP when the phone is already assigned to another DSP', async () => {
    userRepository.findOne.mockResolvedValue(null);
    roleRepository.findOne.mockResolvedValue(role);
    phoneQueryBuilder.getOne.mockResolvedValue({ id: 'other-dsp-id' });

    await expect(service.inviteUser(createUserDto, actor)).rejects.toThrow(
      USER_PHONE_DUPLICATE_MESSAGE,
    );

    expect(userRepository.save).not.toHaveBeenCalled();
  });

  it('rejects inviting a Family user without an assigned client', async () => {
    userRepository.findOne.mockResolvedValue(null);

    await expect(
      service.inviteUser(
        {
          ...createUserDto,
          role: 'FAMILY',
          clientIds: [],
        },
        actor,
      ),
    ).rejects.toThrow('Family role users must be assigned exactly one client');

    expect(roleRepository.findOne).not.toHaveBeenCalled();
    expect(userRepository.save).not.toHaveBeenCalled();
  });

  it('rejects inviting a Family user with more than one client', async () => {
    userRepository.findOne.mockResolvedValue(null);

    await expect(
      service.inviteUser(
        {
          ...createUserDto,
          role: 'FAMILY',
          clientIds: ['client-a', 'client-b'],
        },
        actor,
      ),
    ).rejects.toThrow('Family role users can be assigned at most one client');

    expect(roleRepository.findOne).not.toHaveBeenCalled();
    expect(userRepository.save).not.toHaveBeenCalled();
  });

  it('rejects inviting a non-superadmin user without address fields', async () => {
    userRepository.findOne.mockResolvedValue(null);
    roleRepository.findOne.mockResolvedValue({
      id: 'rp-role-id',
      slug: 'RESPONSIBLE_PARTY',
      name: 'Designated Representative',
    });

    await expect(
      service.inviteUser(
        {
          ...createUserDto,
          role: 'RESPONSIBLE_PARTY',
          clientIds: ['client-a', 'client-b'],
          address: undefined,
          city: undefined,
          zipCode: undefined,
          state: undefined,
          county: undefined,
          stateCounties: undefined,
        },
        actor,
      ),
    ).rejects.toThrow('Address, city, and zip code are required');

    expect(userRepository.save).not.toHaveBeenCalled();
  });

  it('rejects changing the role of an existing Designated Representative', async () => {
    const superAdminActor = {
      ...actor,
      role: 'SUPERADMIN',
    } as AuthTokenPayload;

    userRepository.findOne.mockResolvedValue({
      id: 'rp-user-id',
      email: 'rp@example.com',
      firstName: 'Jane',
      lastName: 'RP',
      status: UserStatus.ACTIVE,
      role: {
        id: 'rp-role-id',
        slug: 'RESPONSIBLE_PARTY',
        name: 'Designated Representative',
      },
      address: '123 Main St',
      city: 'Oklahoma City',
      zipCode: '73109',
      state: 'Oklahoma',
    });
    userOrgRepository.findOne.mockResolvedValue({
      userId: 'rp-user-id',
      orgId: superAdminActor.org_id,
    });

    await expect(
      service.update('rp-user-id', { role: 'DSP' }, superAdminActor),
    ).rejects.toThrow('Designated Representative role cannot be changed');

    expect(userRepository.update).not.toHaveBeenCalled();
  });

  it('invites a Designated Representative with address and multi-client links', async () => {
    userRepository.findOne.mockResolvedValue(null);
    roleRepository.findOne.mockResolvedValue({
      id: 'rp-role-id',
      slug: 'RESPONSIBLE_PARTY',
      name: 'Designated Representative',
    });
    userRepository.create.mockImplementation(
      (payload: Partial<User>) => payload as User,
    );
    userRepository.save.mockResolvedValue({
      id: 'rp-user-id',
      firstName: 'Jane',
      lastName: 'RP',
      email: normalizedEmail,
    });
    userRepository.update.mockResolvedValue({ affected: 1 });
    mailService.sendInviteMail.mockResolvedValue(undefined);

    await service.inviteUser(
      {
        ...createUserDto,
        role: 'RESPONSIBLE_PARTY',
        clientIds: ['client-a', 'client-b'],
        address: '123 Main St',
        city: 'Oklahoma City',
        zipCode: '73109',
        state: 'Oklahoma',
      },
      actor,
    );

    expect(caregiverPatientRepository.save).not.toHaveBeenCalled();
    expect(responsiblePartyPatientRepository.save).toHaveBeenCalledWith([
      {
        userId: 'rp-user-id',
        clientId: 'client-a',
        accessToSensitiveInformation: false,
      },
      {
        userId: 'rp-user-id',
        clientId: 'client-b',
        accessToSensitiveInformation: false,
      },
    ]);
  });

  it('reports DSP phone availability for validation checks', async () => {
    const result = await service.checkDspPhoneAvailable(
      '+1-123-456-7890',
      actor,
    );

    expect(result.data).toEqual({ available: true });
  });

  it('reports DSP phone unavailable when another DSP already uses it', async () => {
    phoneQueryBuilder.getOne.mockResolvedValue({ id: 'other-dsp-id' });

    const result = await service.checkDspPhoneAvailable(
      '+1-123-456-7890',
      actor,
    );

    expect(result.data).toEqual({ available: false });
    expect(result.message).toBe(USER_PHONE_DUPLICATE_MESSAGE);
  });

  describe('updateSelfDisplayPreferences', () => {
    it('accepts a canonical IANA timezone in a partial update', async () => {
      const selfProfileQueryBuilder = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({
          id: actor.id,
          preferredTimezone: 'America/Los_Angeles',
          uiScaleDesktop: 125,
          uiScaleMobile: null,
        }),
      };
      userRepository.createQueryBuilder.mockReturnValue(
        selfProfileQueryBuilder,
      );
      userRepository.update.mockResolvedValue({ affected: 1 });

      const result = await service.updateSelfDisplayPreferences(actor, {
        preferredTimezone: 'America/Los_Angeles',
        uiScaleDesktop: 125,
      });

      expect(userRepository.update).toHaveBeenCalledWith(
        actor.id,
        expect.objectContaining({
          preferredTimezone: 'America/Los_Angeles',
          uiScaleDesktop: 125,
          updatedBy: actor.id,
        }),
      );
      expect(result).toEqual(
        expect.objectContaining({
          preferredTimezone: 'America/Los_Angeles',
          uiScaleDesktop: 125,
          uiScaleMobile: null,
        }),
      );
    });

    it.each(['America/New_York', 'Asia/Kolkata'])(
      'accepts timezone known to moment-timezone: %s',
      async (preferredTimezone) => {
        userRepository.createQueryBuilder.mockReturnValue({
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          select: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue({
            id: actor.id,
            preferredTimezone,
            uiScaleDesktop: null,
            uiScaleMobile: null,
          }),
        });
        userRepository.update.mockResolvedValue({ affected: 1 });

        const result = await service.updateSelfDisplayPreferences(actor, {
          preferredTimezone,
        });

        expect(userRepository.update).toHaveBeenCalledWith(actor.id, {
          preferredTimezone,
          updatedBy: actor.id,
        });
        expect(result.preferredTimezone).toBe(preferredTimezone);
      },
    );

    it('rejects invalid scale', async () => {
      await expect(
        service.updateSelfDisplayPreferences(actor, {
          uiScaleMobile: 123 as any,
        }),
      ).rejects.toThrow();
    });

    it.each(['PST', 'Not/AZone'])(
      'rejects non-canonical or invalid timezone %s',
      async (preferredTimezone) => {
        await expect(
          service.updateSelfDisplayPreferences(actor, {
            preferredTimezone,
          }),
        ).rejects.toThrow(`Invalid timezone: ${preferredTimezone}`);
        expect(userRepository.update).not.toHaveBeenCalled();
      },
    );

    it('rejects a valid IANA timezone with non-canonical casing', async () => {
      await expect(
        service.updateSelfDisplayPreferences(actor, {
          preferredTimezone: 'america/new_york',
        }),
      ).rejects.toThrow('Invalid timezone: america/new_york');
      expect(userRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('updateSelfCommunicationPreferences', () => {
    const selfProfileQueryBuilder = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };

    beforeEach(() => {
      userRepository.createQueryBuilder.mockReturnValue(
        selfProfileQueryBuilder,
      );
    });

    it('persists email method and updates email', async () => {
      userRepository.findOne.mockResolvedValue(null);
      selfProfileQueryBuilder.getOne.mockResolvedValue({
        id: actor.id,
        firstName: 'Jane',
        lastName: 'User',
        email: 'updated@example.com',
        phone: '+1-555-0100',
        state: null,
        county: null,
        stateCounties: null,
        twoFactorEnabled: false,
        preferredLanguage: 'en',
        preferredTimezone: null,
        preferredCommunicationMethod: 'email',
        uiScaleDesktop: null,
        uiScaleMobile: null,
        welcomePreferencesCompletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        activatedAt: null,
        role: { id: 'role-id', name: 'Admin', slug: 'ADMIN' },
      });
      userRepository.update.mockResolvedValue({ affected: 1 });

      const result = await service.updateSelfCommunicationPreferences(actor, {
        preferredCommunicationMethod: 'email',
        email: 'Updated@Example.com',
      });

      expect(userRepository.update).toHaveBeenCalledWith(
        actor.id,
        expect.objectContaining({
          preferredCommunicationMethod: 'email',
          email: 'updated@example.com',
          updatedBy: actor.id,
        }),
      );
      expect(result).toEqual(
        expect.objectContaining({
          preferredCommunicationMethod: 'email',
          email: 'updated@example.com',
        }),
      );
    });

    it('persists text method and updates phone', async () => {
      phoneQueryBuilder.getOne.mockResolvedValue(null);
      userRepository.createQueryBuilder
        .mockReturnValueOnce(phoneQueryBuilder)
        .mockReturnValueOnce(selfProfileQueryBuilder);
      selfProfileQueryBuilder.getOne.mockResolvedValue({
        id: actor.id,
        firstName: 'Jane',
        lastName: 'User',
        email: 'jane@example.com',
        phone: '+1-555-999-8888',
        state: null,
        county: null,
        stateCounties: null,
        twoFactorEnabled: false,
        preferredLanguage: 'en',
        preferredTimezone: null,
        preferredCommunicationMethod: 'text',
        uiScaleDesktop: null,
        uiScaleMobile: null,
        welcomePreferencesCompletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        activatedAt: null,
        role: { id: 'role-id', name: 'Admin', slug: 'ADMIN' },
      });
      userRepository.update.mockResolvedValue({ affected: 1 });

      const result = await service.updateSelfCommunicationPreferences(actor, {
        preferredCommunicationMethod: 'text',
        phone: '+1-555-999-8888',
      });

      expect(userRepository.update).toHaveBeenCalledWith(
        actor.id,
        expect.objectContaining({
          preferredCommunicationMethod: 'text',
          phone: '+1-555-999-8888',
          updatedBy: actor.id,
        }),
      );
      expect(result.preferredCommunicationMethod).toBe('text');
    });

    it('rejects duplicate email', async () => {
      userRepository.findOne.mockResolvedValue({ id: 'other-user-id' });

      await expect(
        service.updateSelfCommunicationPreferences(actor, {
          preferredCommunicationMethod: 'email',
          email: 'taken@example.com',
        }),
      ).rejects.toThrow(USER_EMAIL_DUPLICATE_MESSAGE);
      expect(userRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('completeSelfWelcomePreferences', () => {
    const selfProfileQueryBuilder = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };

    beforeEach(() => {
      userRepository.createQueryBuilder.mockReturnValue(
        selfProfileQueryBuilder,
      );
    });

    it('persists language, UI scale, and welcome completion timestamp', async () => {
      const completedAt = new Date('2026-08-21T12:00:00.000Z');
      selfProfileQueryBuilder.getOne.mockResolvedValue({
        id: actor.id,
        firstName: 'Jane',
        lastName: 'User',
        email: 'jane@example.com',
        phone: '+1-555-0100',
        state: null,
        county: null,
        twoFactorEnabled: false,
        preferredLanguage: 'es',
        preferredTimezone: null,
        uiScaleDesktop: 125,
        uiScaleMobile: null,
        welcomePreferencesCompletedAt: completedAt,
        createdAt: completedAt,
        updatedAt: completedAt,
        activatedAt: completedAt,
        role: { id: 'role-id', name: 'Admin', slug: 'ADMIN' },
      });
      userRepository.update.mockResolvedValue({ affected: 1 });

      const result = await service.completeSelfWelcomePreferences(actor, {
        preferredLanguage: 'es',
        uiScaleDesktop: 125,
      });

      expect(userRepository.update).toHaveBeenCalledWith(
        actor.id,
        expect.objectContaining({
          preferredLanguage: 'es',
          uiScaleDesktop: 125,
          updatedBy: actor.id,
          welcomePreferencesCompletedAt: expect.any(Date),
        }),
      );
      expect(result).toEqual(
        expect.objectContaining({
          preferredLanguage: 'es',
          uiScaleDesktop: 125,
          welcomePreferencesCompletedAt: completedAt,
        }),
      );
    });

    it('rejects when no UI scale is provided', async () => {
      await expect(
        service.completeSelfWelcomePreferences(actor, {
          preferredLanguage: 'en',
        }),
      ).rejects.toThrow('At least one UI scale preference is required');
      expect(userRepository.update).not.toHaveBeenCalled();
    });

    it('rejects invalid UI scale', async () => {
      await expect(
        service.completeSelfWelcomePreferences(actor, {
          preferredLanguage: 'en',
          uiScaleMobile: 123 as any,
        }),
      ).rejects.toThrow('Invalid mobile UI scale: 123');
      expect(userRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('findDSPClients', () => {
    const mockDspLookup = (dsp: { id: string } | null) => {
      const queryBuilder = {
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(dsp),
      };
      userRepository.createQueryBuilder.mockReturnValue(queryBuilder);
      return queryBuilder;
    };

    it('returns client ids for a DSP in the actor org', async () => {
      const queryBuilder = mockDspLookup({ id: 'dsp-id' });
      caregiverPatientRepository.find.mockResolvedValue([
        { clientId: 'client-1' },
        { clientId: 'client-2' },
      ]);

      await expect(service.findDSPClients('dsp-id', actor)).resolves.toEqual({
        clientIds: ['client-1', 'client-2'],
      });

      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        'userOrg.orgId = :orgId',
        { orgId: actor.org_id },
      );
    });

    it('does not read assignments for a DSP outside the actor org', async () => {
      mockDspLookup(null);

      await expect(
        service.findDSPClients('other-org-dsp-id', actor),
      ).rejects.toThrow('DSP user not found in your organization');

      expect(caregiverPatientRepository.find).not.toHaveBeenCalled();
    });

    it('requires an org on the session', async () => {
      await expect(
        service.findDSPClients('dsp-id', { ...actor, org_id: undefined }),
      ).rejects.toThrow('Organization context is required');

      expect(caregiverPatientRepository.find).not.toHaveBeenCalled();
    });
  });
});
