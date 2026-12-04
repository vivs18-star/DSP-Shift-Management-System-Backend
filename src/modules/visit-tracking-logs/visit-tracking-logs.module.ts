import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { VisitTrackingLog } from './entity/visit-tracking-logs.entity';

@Module({
  imports: [TypeOrmModule.forFeature([VisitTrackingLog])],
})
export class VisitTrackingLogsModule {}
