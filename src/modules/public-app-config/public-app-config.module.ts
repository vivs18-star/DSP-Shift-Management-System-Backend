import { Module } from '@nestjs/common';
import { PublicAppConfigController } from './public-app-config.controller';

@Module({
  controllers: [PublicAppConfigController],
})
export class PublicAppConfigModule {}
