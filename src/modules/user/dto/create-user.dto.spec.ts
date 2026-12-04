import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateUserDto } from './create-user.dto';
import { UpsertCareAvailabilityDto } from '@modules/care-availability/dto/upsert-care-availability.dto';

const careAvailability = {
  acceptingNewClients: true,
  emergencyShiftCoverage: false,
  ableToTransport: true,
  hasOwnVehicle: false,
  medicationManagement: false,
  medicalEquipment: false,
  pbspSupport: false,
  oisCertification: true,
  aboutMe: 'Hello',
  selections: [
    {
      systemConfigId: '2f6c1b3e-8a5d-4f4e-9d0a-1c2b3d4e5f60',
      weekday: 'MONDAY',
      explanation: 'Mornings',
    },
  ],
};

const baseBody = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  phone: '+1 123-456-7890',
  authProvider: 'EMAIL',
  role: 'DSP',
};

async function run(body: Record<string, unknown>) {
  const dto = plainToInstance(CreateUserDto, body);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, errors };
}

function flatten(
  errors: Awaited<ReturnType<typeof validate>>,
  out: string[] = [],
): string[] {
  for (const e of errors) {
    out.push(...Object.keys(e.constraints ?? {}));
    flatten(e.children ?? [], out);
  }
  return out;
}

describe('CreateUserDto.careAvailability', () => {
  it('validates a JSON string (FormData shape) into nested DTO instances', async () => {
    const { dto, errors } = await run({
      ...baseBody,
      careAvailability: JSON.stringify(careAvailability),
    });
    expect(flatten(errors)).toEqual([]);
    expect(dto.careAvailability).toBeInstanceOf(UpsertCareAvailabilityDto);
    expect(dto.careAvailability?.selections[0].constructor.name).toBe(
      'CareSelectionDto',
    );
    expect(dto.careAvailability?.selections[0].weekday).toBe('MONDAY');
  });

  it('still validates an already-parsed object', async () => {
    const { dto, errors } = await run({ ...baseBody, careAvailability });
    expect(flatten(errors)).toEqual([]);
    expect(dto.careAvailability).toBeInstanceOf(UpsertCareAvailabilityDto);
  });

  it('rejects invalid JSON with a validation error (not a throw)', async () => {
    const { errors } = await run({ ...baseBody, careAvailability: '{nope' });
    expect(errors.some((e) => e.property === 'careAvailability')).toBe(true);
  });

  it('rejects nested invalid values from a JSON string', async () => {
    const { errors } = await run({
      ...baseBody,
      careAvailability: JSON.stringify({
        ...careAvailability,
        selections: [{ systemConfigId: 'not-a-uuid' }],
      }),
    });
    expect(flatten(errors)).toContain('isUuid');
  });

  it('allows careAvailability to be omitted', async () => {
    const { errors } = await run(baseBody);
    expect(flatten(errors)).toEqual([]);
  });
});

describe('Allow 1 to 2 Care DTO', () => {
  it.each([true, false, 'true', 'false'])(
    'accepts and normalizes %s',
    async (value) => {
      const dto = plainToInstance(CreateUserDto, {
        ...baseBody,
        allowOneToTwoCare: value,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.allowOneToTwoCare).toBe(value === true || value === 'true');
    },
  );
  it('rejects a non-boolean permission', async () => {
    const dto = plainToInstance(CreateUserDto, {
      ...baseBody,
      allowOneToTwoCare: 'yes',
    });
    expect(
      (await validate(dto)).some(
        (error) => error.property === 'allowOneToTwoCare',
      ),
    ).toBe(true);
  });
});
describe('CreateUserDto.dateOfBirth', () => {
  it('accepts a past ISO date string (YYYY-MM-DD)', async () => {
    const { errors } = await run({ ...baseBody, dateOfBirth: '2000-10-14' });
    expect(flatten(errors)).toEqual([]);
  });

  it('rejects a future ISO date string', async () => {
    const { errors } = await run({ ...baseBody, dateOfBirth: '2099-01-01' });
    const messages = errors
      .filter((e) => e.property === 'dateOfBirth')
      .flatMap((e) => Object.values(e.constraints ?? {}));
    expect(messages).toContain('Date of birth cannot be in the future');
  });
});
