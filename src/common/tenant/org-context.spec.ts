import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  assertNoForeignOrgIdentifiers,
  assertOrgOwnership,
  enforceOrgContext,
  ORG_CONTEXT_MISMATCH_MESSAGE,
  ORG_CONTEXT_REQUIRED_MESSAGE,
  type OrgScopedRequest,
  requireOrgId,
} from './org-context';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';

describe('org-context', () => {
  describe('requireOrgId', () => {
    it('returns the credential org', () => {
      expect(requireOrgId({ id: 'u1', org_id: ORG_A })).toBe(ORG_A);
    });

    it.each([undefined, null, {}, { org_id: '' }, { org_id: '   ' }])(
      'fails closed (403) without org context: %p',
      (user) => {
        expect(() => requireOrgId(user as never)).toThrow(
          new ForbiddenException(ORG_CONTEXT_REQUIRED_MESSAGE),
        );
      },
    );
  });

  describe('assertNoForeignOrgIdentifiers', () => {
    it('allows requests without client org identifiers', () => {
      expect(() =>
        assertNoForeignOrgIdentifiers(
          { params: { id: 'x' }, query: { page: '1' }, body: { name: 'n' } },
          ORG_A,
        ),
      ).not.toThrow();
    });

    it('allows client org identifiers equal to the credential org', () => {
      expect(() =>
        assertNoForeignOrgIdentifiers(
          {
            query: { org_id: ORG_A.toUpperCase() },
            body: { orgId: ORG_A, organizationId: '' },
          },
          ORG_A,
        ),
      ).not.toThrow();
    });

    it.each([
      ['query', 'org_id'],
      ['query', 'orgId'],
      ['body', 'organization_id'],
      ['body', 'organizationId'],
      ['params', 'orgId'],
    ])('rejects a foreign org in %s.%s', (source, key) => {
      expect(() =>
        assertNoForeignOrgIdentifiers(
          { [source]: { [key]: ORG_B } } as OrgScopedRequest,
          ORG_A,
        ),
      ).toThrow(new ForbiddenException(ORG_CONTEXT_MISMATCH_MESSAGE));
    });

    it('rejects array values that contain a foreign org', () => {
      expect(() =>
        assertNoForeignOrgIdentifiers(
          { query: { org_id: [ORG_A, ORG_B] } },
          ORG_A,
        ),
      ).toThrow(ForbiddenException);
    });
  });

  describe('enforceOrgContext', () => {
    it('exposes the credential org on the request', () => {
      const request = { user: { id: 'u1', org_id: ORG_A }, query: {} };
      expect(enforceOrgContext(request)).toEqual({ orgId: ORG_A });
      expect(request).toHaveProperty('orgContext', { orgId: ORG_A });
    });

    it('never trusts a client-supplied org when the credential has none', () => {
      expect(() =>
        enforceOrgContext({ user: { id: 'u1' }, query: { org_id: ORG_A } }),
      ).toThrow(new ForbiddenException(ORG_CONTEXT_REQUIRED_MESSAGE));
    });
  });

  describe('assertOrgOwnership', () => {
    it('returns resources owned by the credential org', () => {
      const resource = { id: 'r1', orgId: ORG_A };
      expect(assertOrgOwnership(resource, ORG_A)).toBe(resource);
    });

    it.each([null, undefined, { id: 'r1', orgId: ORG_B }, { id: 'r1' }])(
      'hides resources of other orgs as 404: %p',
      (resource) => {
        expect(() => assertOrgOwnership(resource as never, ORG_A)).toThrow(
          NotFoundException,
        );
      },
    );
  });
});
