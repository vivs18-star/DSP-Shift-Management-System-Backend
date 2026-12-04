import {
  assignUnityAdminToDsp,
  ensureUnityAdminClient,
  isUnityAdminClientName,
  UNITY_ADMIN_CLIENT,
  UNITY_ADMIN_DISPLAY_NAME,
} from './unity-admin-client';

describe('unity-admin-client', () => {
  it('matches the Unity Admin display name the DSP clock-in button uses', () => {
    expect(UNITY_ADMIN_DISPLAY_NAME.toLowerCase()).toContain('unity admin');
    expect(
      isUnityAdminClientName(
        UNITY_ADMIN_CLIENT.firstName,
        UNITY_ADMIN_CLIENT.lastName,
      ),
    ).toBe(true);
    expect(isUnityAdminClientName('Unity Admin', '')).toBe(true);
    expect(isUnityAdminClientName('Jane', 'Doe')).toBe(false);
  });

  it('reuses an existing Unity Admin client in the org', async () => {
    const existing = { id: 'unity-admin-id', orgId: 'org-1' };
    const patientRepo = {
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(existing),
      }),
      create: jest.fn(),
      save: jest.fn(),
    };

    await expect(
      ensureUnityAdminClient(patientRepo as never, 'org-1'),
    ).resolves.toEqual(existing);
    expect(patientRepo.save).not.toHaveBeenCalled();
  });

  it('creates a Unity Admin client when the org does not have one', async () => {
    const created = { id: 'new-unity-admin', orgId: 'org-1' };
    const patientRepo = {
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      }),
      create: jest.fn((row: Record<string, unknown>) => row),
      save: jest.fn().mockResolvedValue(created),
    };

    await expect(
      ensureUnityAdminClient(patientRepo as never, 'org-1'),
    ).resolves.toEqual(created);
    expect(patientRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: 'org-1',
        firstName: 'Unity',
        lastName: 'Admin',
        phone: 'N/A',
        status: 'ACTIVE',
        availableHours: 0,
      }),
    );
  });

  it('assigns the Unity Admin client to a DSP when the link is missing', async () => {
    const patientRepo = {
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({ id: 'unity-admin-id' }),
      }),
    };
    const caregiverRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn().mockResolvedValue({ id: 'link-id' }),
    };

    await assignUnityAdminToDsp(
      patientRepo as never,
      caregiverRepo as never,
      'org-1',
      'dsp-1',
    );

    expect(caregiverRepo.save).toHaveBeenCalledWith({
      userId: 'dsp-1',
      clientId: 'unity-admin-id',
    });
  });

  it('does not duplicate an existing Unity Admin assignment', async () => {
    const patientRepo = {
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({ id: 'unity-admin-id' }),
      }),
    };
    const caregiverRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 'link-id' }),
      save: jest.fn(),
    };

    await assignUnityAdminToDsp(
      patientRepo as never,
      caregiverRepo as never,
      'org-1',
      'dsp-1',
    );

    expect(caregiverRepo.save).not.toHaveBeenCalled();
  });
});
