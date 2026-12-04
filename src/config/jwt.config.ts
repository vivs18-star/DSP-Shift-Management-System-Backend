import 'dotenv/config';
import { JwtModuleOptions } from '@nestjs/jwt';
import { IJwtOptions } from '@common/types';
import { parseInt } from '@common/utils';

export const jwtConfig = (option?: IJwtOptions): JwtModuleOptions => {
  const jwtConfiguration: JwtModuleOptions = {
    secret: option?.jwtSecret ?? process.env.JWT_SECRET,
    signOptions: {
      expiresIn: parseInt(
        option?.jwtExpiresIn ?? process.env.JWT_EXPIRES_IN ?? '1h',
      ),
    },
  };

  if (
    !jwtConfiguration.secret ||
    jwtConfiguration.secret === 'defaultSecretKey'
  ) {
    throw new Error('FATAL: JWT_SECRET is missing or using insecure default');
  }

  return jwtConfiguration;
};
