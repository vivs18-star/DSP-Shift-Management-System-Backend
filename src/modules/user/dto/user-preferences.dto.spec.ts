import { validateSync } from 'class-validator';

import {
  UpdateCommunicationPreferencesDto,
  UpdateDisplayPreferencesDto,
} from './user-preferences.dto';

describe('UpdateDisplayPreferencesDto', () => {
  it('rejects preferredTimezone values longer than 64 characters', () => {
    const dto = new UpdateDisplayPreferencesDto();
    dto.preferredTimezone = 'A'.repeat(65);

    const errors = validateSync(dto);

    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          property: 'preferredTimezone',
          constraints: expect.objectContaining({
            maxLength: expect.any(String),
          }),
        }),
      ]),
    );
  });
});

describe('UpdateCommunicationPreferencesDto', () => {
  it('requires email when method is email', () => {
    const dto = new UpdateCommunicationPreferencesDto();
    dto.preferredCommunicationMethod = 'email';

    const errors = validateSync(dto);

    expect(errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ property: 'email' })]),
    );
  });

  it('requires phone when method is text', () => {
    const dto = new UpdateCommunicationPreferencesDto();
    dto.preferredCommunicationMethod = 'text';

    const errors = validateSync(dto);

    expect(errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ property: 'phone' })]),
    );
  });

  it('accepts email method with a valid email', () => {
    const dto = new UpdateCommunicationPreferencesDto();
    dto.preferredCommunicationMethod = 'email';
    dto.email = 'user@example.com';

    expect(validateSync(dto)).toEqual([]);
  });

  it('accepts phone_call method with a valid phone', () => {
    const dto = new UpdateCommunicationPreferencesDto();
    dto.preferredCommunicationMethod = 'phone_call';
    dto.phone = '+1-555-123-4567';

    expect(validateSync(dto)).toEqual([]);
  });

  it('rejects invalid preferredCommunicationMethod', () => {
    const dto = new UpdateCommunicationPreferencesDto();
    dto.preferredCommunicationMethod = 'fax' as never;

    const errors = validateSync(dto);

    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          property: 'preferredCommunicationMethod',
        }),
      ]),
    );
  });
});
