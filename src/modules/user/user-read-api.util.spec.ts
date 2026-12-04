import { BadRequestException } from '@nestjs/common';
import {
  resolveUserReadColumns,
  stripSensitiveUserFields,
} from './user-read-api.util';

describe('user-read-api.util', () => {
  describe('resolveUserReadColumns', () => {
    it('returns defaults when columns are omitted', () => {
      expect(resolveUserReadColumns(['id', 'email'], undefined)).toEqual([
        'id',
        'email',
      ]);
    });

    it('merges allowed requested columns', () => {
      expect(resolveUserReadColumns(['id'], ['firstName', 'gender'])).toEqual([
        'id',
        'firstName',
        'gender',
      ]);
    });

    it('rejects sensitive columns', () => {
      expect(() => resolveUserReadColumns(['id'], ['password'])).toThrow(
        BadRequestException,
      );
      expect(() => resolveUserReadColumns(['id'], ['resetPassToken'])).toThrow(
        BadRequestException,
      );
    });

    it('rejects unknown columns', () => {
      expect(() => resolveUserReadColumns(['id'], ['notARealColumn'])).toThrow(
        BadRequestException,
      );
    });

    it('allows virtual role column without selecting user.role', () => {
      expect(resolveUserReadColumns(['id'], ['role', 'email'])).toEqual([
        'id',
        'email',
      ]);
    });
  });

  describe('stripSensitiveUserFields', () => {
    it('removes sensitive keys from plain objects', () => {
      const input = {
        id: 'u1',
        email: 'a@b.com',
        password: 'hash',
        resetPassToken: 'token',
      };
      expect(stripSensitiveUserFields(input)).toEqual({
        id: 'u1',
        email: 'a@b.com',
      });
    });
  });
});
