import { resolve } from 'path';
import { BadRequestException } from '@nestjs/common';
import {
  assertSafeStorageKey,
  buildStorageKey,
  resolveAbsoluteStoragePath,
} from './storage-key.util';

const ORG = '11111111-1111-1111-1111-111111111111';
const ENTITY = '22222222-2222-2222-2222-222222222222';
const UNIQUE = '33333333-3333-3333-3333-333333333333';

describe('assertSafeStorageKey', () => {
  it('normalizes a relative posix key', () => {
    expect(assertSafeStorageKey('client/org/file.pdf')).toBe(
      'client/org/file.pdf',
    );
  });

  it('rejects path traversal and absolute paths', () => {
    expect(() => assertSafeStorageKey('../secret')).toThrow(
      BadRequestException,
    );
    expect(() => assertSafeStorageKey('client/../secret')).toThrow(
      BadRequestException,
    );
    expect(() => assertSafeStorageKey('/etc/passwd')).toThrow(
      BadRequestException,
    );
    expect(() => assertSafeStorageKey('')).toThrow(BadRequestException);
  });
});

describe('resolveAbsoluteStoragePath', () => {
  it('joins under the uploads root', () => {
    const root = '/var/app/uploads';
    expect(resolveAbsoluteStoragePath(root, 'client/a/b.pdf')).toBe(
      resolve(root, 'client/a/b.pdf'),
    );
  });
});

describe('buildStorageKey', () => {
  it('matches the existing uploads tree per entity type', () => {
    expect(
      buildStorageKey({
        entityType: 'PATIENT',
        orgId: ORG,
        entityId: ENTITY,
        originalFilename: 'care-plan.pdf',
        uniqueId: UNIQUE,
      }),
    ).toBe(`client/${ORG}/${ENTITY}/${UNIQUE}.pdf`);

    expect(
      buildStorageKey({
        entityType: 'DSP',
        orgId: ORG,
        entityId: ENTITY,
        uniqueId: UNIQUE,
      }),
    ).toBe(`dsp/${ORG}/${ENTITY}/${UNIQUE}`);

    expect(
      buildStorageKey({
        entityType: 'CARE_COORDINATOR',
        orgId: ORG,
        entityId: ENTITY,
        uniqueId: UNIQUE,
      }),
    ).toBe(`care-coordinators/${ENTITY}/${UNIQUE}`);

    expect(
      buildStorageKey({
        entityType: 'SHIFT',
        orgId: ORG,
        entityId: ENTITY,
        uniqueId: UNIQUE,
      }),
    ).toBe(`shift/${ORG}/${ENTITY}/${UNIQUE}`);

    expect(
      buildStorageKey({
        entityType: 'USER',
        orgId: ORG,
        entityId: ENTITY,
        uniqueId: UNIQUE,
      }),
    ).toBe(`users/${ORG}/${ENTITY}/${UNIQUE}`);

    expect(
      buildStorageKey({
        entityType: 'SYSTEM',
        orgId: ORG,
        uniqueId: UNIQUE,
      }),
    ).toBe(`files/${ORG}/system/${UNIQUE}`);

    expect(
      buildStorageKey({
        entityType: 'FORM_SUBMISSION',
        orgId: ORG,
        entityId: ENTITY,
        uniqueId: UNIQUE,
      }),
    ).toBe(`form-submissions/${ORG}/${ENTITY}/${UNIQUE}`);
    expect(
      buildStorageKey({
        entityType: 'CHAT',
        orgId: ORG,
        entityId: ENTITY,
        uniqueId: UNIQUE,
      }),
    ).toBe(`chat/${ORG}/${ENTITY}/${UNIQUE}`);

    expect(
      buildStorageKey({
        entityType: 'RELEASE_UPDATE',
        entityId: ENTITY,
        uniqueId: UNIQUE,
      }),
    ).toBe(`release-updates/${ENTITY}/${UNIQUE}`);
  });

  it('falls back to unknown segments and misc prefix', () => {
    expect(
      buildStorageKey({
        entityType: 'OTHER',
        orgId: 'not-a-uuid',
        uniqueId: UNIQUE,
      }),
    ).toBe(`others/${UNIQUE}`);

    expect(
      buildStorageKey({
        entityType: 'UNKNOWN',
        orgId: 'not-a-uuid',
        uniqueId: UNIQUE,
      }),
    ).toBe(`files/unknown/misc/${UNIQUE}`);
  });
});
