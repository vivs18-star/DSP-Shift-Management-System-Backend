import { BadRequestException } from '@nestjs/common';

import {
  assertDspDemographicsRequired,
  resolveDspProfileFieldsForWrite,
  shouldValidateUserProfileCompleteness,
} from './user-dsp-profile.util';

describe('user-dsp-profile.util', () => {
  describe('assertDspDemographicsRequired', () => {
    it('requires gender and date of birth for DSP', () => {
      expect(() =>
        assertDspDemographicsRequired('DSP', { gender: '', dateOfBirth: '' }),
      ).toThrow(BadRequestException);
      expect(() =>
        assertDspDemographicsRequired('DSP', {
          gender: 'MALE',
          dateOfBirth: '1990-01-01',
        }),
      ).not.toThrow();
    });

    it('ignores non-DSP roles', () => {
      expect(() =>
        assertDspDemographicsRequired('ADMIN', { gender: '', dateOfBirth: '' }),
      ).not.toThrow();
    });
  });

  describe('shouldValidateUserProfileCompleteness', () => {
    it('skips validation for auth-only patches', () => {
      expect(
        shouldValidateUserProfileCompleteness({ resetPassToken: 'token' }),
      ).toBe(false);
      expect(
        shouldValidateUserProfileCompleteness({
          password: 'secret',
          status: 'ACTIVE',
        }),
      ).toBe(false);
    });

    it('requires validation when location, demographics, or role change', () => {
      expect(shouldValidateUserProfileCompleteness({ gender: 'MALE' })).toBe(
        true,
      );
      expect(
        shouldValidateUserProfileCompleteness({ address: '123 Main St' }),
      ).toBe(true);
      expect(shouldValidateUserProfileCompleteness({ role: 'DSP' })).toBe(true);
    });
  });

  describe('resolveDspProfileFieldsForWrite', () => {
    it('normalizes DSP gender and DOB', () => {
      expect(
        resolveDspProfileFieldsForWrite('DSP', {
          gender: 'male',
          dateOfBirth: ' 1990-05-01 ',
        }),
      ).toEqual({ gender: 'MALE', dateOfBirth: '1990-05-01' });
    });
  });
});
