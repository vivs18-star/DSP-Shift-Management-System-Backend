import { Module } from '@nestjs/common';
import { TrainingTtsController } from './training-tts.controller';
import { TrainingTtsService } from './training-tts.service';

@Module({
  controllers: [TrainingTtsController],
  providers: [TrainingTtsService],
  exports: [TrainingTtsService],
})
export class TrainingTtsModule {}
