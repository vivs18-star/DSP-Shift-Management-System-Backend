import { ClassSerializerInterceptor, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { instanceToPlain } from 'class-transformer';
import { lastValueFrom, of } from 'rxjs';
import { ResponseInterceptor } from '@common/interceptors/response.interceptor';
import { User } from './entities/user.entity';
import { UserController } from './user.controller';

function buildUserEntityWithSecrets(): User {
  return Object.assign(new User(), {
    id: 'user-id-1',
    firstName: 'Test',
    lastName: 'User',
    email: 'test@example.com',
    phone: '5551234567',
    roleId: 'role-id-1',
    password: 'bcrypt-hash-redacted',
    resetPassToken: 'reset-token-redacted',
    loginOtpToken: 'otp-token-redacted',
  });
}

function createExecutionContext(): ExecutionContext {
  return {
    getHandler: () =>
      // Reflector matches this method by identity. It is not called.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      UserController.prototype.findOne,
    getClass: () => UserController,
    switchToHttp: () => ({
      getRequest: () => ({}),
      getResponse: () => ({}),
    }),
  } as ExecutionContext;
}

describe('UserController serialization (CRIT-SEC-03)', () => {
  const classSerializer = new ClassSerializerInterceptor(new Reflector());
  const responseInterceptor = new ResponseInterceptor();
  const context = createExecutionContext();

  it('@Exclude() on User entity omits secrets from plain output', () => {
    const plain = instanceToPlain(buildUserEntityWithSecrets());
    expect(plain).toMatchObject({
      id: 'user-id-1',
      email: 'test@example.com',
    });
    expect(plain).not.toHaveProperty('password');
    expect(plain).not.toHaveProperty('resetPassToken');
    expect(plain).not.toHaveProperty('loginOtpToken');
  });

  it('ClassSerializerInterceptor strips secrets from paginated list payloads', async () => {
    const user = buildUserEntityWithSecrets();
    const handlerResult = {
      data: {
        rows: [user],
        total: 1,
        page: 1,
        limit: 10,
        hasMore: false,
      },
      message: 'Success',
    };

    const serialized = await lastValueFrom(
      classSerializer.intercept(context, {
        handle: () => of(handlerResult),
      }),
    );

    const row = (serialized as typeof handlerResult).data.rows[0] as Record<
      string,
      unknown
    >;
    expect(row.email).toBe('test@example.com');
    expect(row).not.toHaveProperty('password');
    expect(row).not.toHaveProperty('resetPassToken');
    expect(row).not.toHaveProperty('loginOtpToken');
  });

  it('ResponseInterceptor preserves structure after ClassSerializerInterceptor', async () => {
    const user = buildUserEntityWithSecrets();
    const servicePayload = {
      rows: [user],
      total: 1,
      page: 1,
      limit: 10,
      hasMore: false,
    };

    const serialized = await lastValueFrom(
      classSerializer.intercept(context, {
        handle: () => of(servicePayload),
      }),
    );

    const wrapped = await lastValueFrom(
      responseInterceptor.intercept(context, {
        handle: () => of(serialized),
      }),
    );

    expect(wrapped.success).toBe(true);
    expect(wrapped.message).toBe('Success');
    const row = (wrapped.data as { rows: Record<string, unknown>[] }).rows[0];
    expect(row).not.toHaveProperty('password');
    expect(row).not.toHaveProperty('resetPassToken');
    expect(row).not.toHaveProperty('loginOtpToken');
  });
});
