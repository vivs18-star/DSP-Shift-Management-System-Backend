import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { LlmUsageRecord } from '@modules/ai-assist/entities/llm-usage-record.entity';
import { User } from '@modules/user/entities/user.entity';
import { LlmUsageController } from './llm-usage.controller';
import { LlmUsageService } from './llm-usage.service';

@Module({
  imports: [TypeOrmModule.forFeature([LlmUsageRecord, User])],
  controllers: [LlmUsageController],
  providers: [LlmUsageService, JwtAuthGuard],
})
export class LlmUsageModule {}
