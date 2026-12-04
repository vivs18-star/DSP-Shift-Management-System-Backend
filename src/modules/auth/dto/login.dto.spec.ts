import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { LoginDto } from './index.dto';

const VALID_ORG_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('LoginDto org_id', () => {
  const validateLogin = (body: Record<string, unknown>) => {
    const dto = plainToInstance(LoginDto, body);
    return validateSync(dto).filter((error) => error.property === 'org_id');
  };

  it('allows org_id to be omitted', () => {
    expect(
      validateLogin({
        email: 'user@example.com',
        password: 'Password@123',
      }),
    ).toEqual([]);
  });

  it('accepts a valid UUID org_id', () => {
    expect(
      validateLogin({
        email: 'user@example.com',
        password: 'Password@123',
        org_id: VALID_ORG_ID,
      }),
    ).toEqual([]);
  });

  it('treats blank org_id as omitted', () => {
    expect(
      validateLogin({
        email: 'user@example.com',
        password: 'Password@123',
        org_id: '   ',
      }),
    ).toEqual([]);
  });

  it('rejects non-UUID org_id values', () => {
    const errors = validateLogin({
      email: 'user@example.com',
      password: 'Password@123',
      org_id: 'not-a-uuid',
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          property: 'org_id',
          constraints: expect.objectContaining({
            isUuid: expect.any(String),
          }),
        }),
      ]),
    );
  });
});
