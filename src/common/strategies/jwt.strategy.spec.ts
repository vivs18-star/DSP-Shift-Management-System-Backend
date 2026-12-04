import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
  let assertAccessSessionUsable: jest.Mock;
  let strategy: JwtStrategy;

  beforeEach(() => {
    assertAccessSessionUsable = jest.fn().mockResolvedValue(undefined);
    strategy = new JwtStrategy(
      { get: jest.fn().mockReturnValue('test-secret') } as never,
      { assertAccessSessionUsable } as never,
    );
  });

  it('accepts access tokens', async () => {
    await expect(
      strategy.validate({
        id: 'user-1',
        token_type: 'access',
        login_key: 'login-1',
      }),
    ).resolves.toEqual(expect.objectContaining({ id: 'user-1' }));
    expect(assertAccessSessionUsable).toHaveBeenCalledWith('user-1', 'login-1');
  });

  it('accepts legacy tokens without a token_type claim', async () => {
    await expect(strategy.validate({ id: 'user-1' })).resolves.toEqual(
      expect.objectContaining({ id: 'user-1' }),
    );
  });

  it('rejects refresh tokens used as bearer credentials', async () => {
    await expect(
      strategy.validate({ id: 'user-1', token_type: 'refresh' }),
    ).rejects.toThrow(UnauthorizedException);
    expect(assertAccessSessionUsable).not.toHaveBeenCalled();
  });

  // MED-SEC-01: a deactivated user kept working for ~24h on their access token.
  it('rejects an access token of a deactivated user', async () => {
    assertAccessSessionUsable.mockRejectedValue(
      new UnauthorizedException('Account is inactive'),
    );

    await expect(
      strategy.validate({
        id: 'user-1',
        token_type: 'access',
        login_key: 'login-1',
      }),
    ).rejects.toThrow('Account is inactive');
  });

  // MED-SEC-01: login_key was never checked, so logout did not end the session.
  it('rejects an access token whose session (login_key) was revoked', async () => {
    assertAccessSessionUsable.mockRejectedValue(
      new UnauthorizedException('Session has been signed out or revoked'),
    );

    await expect(
      strategy.validate({
        id: 'user-1',
        token_type: 'access',
        login_key: 'revoked-login',
      }),
    ).rejects.toThrow('Session has been signed out or revoked');
  });
});
