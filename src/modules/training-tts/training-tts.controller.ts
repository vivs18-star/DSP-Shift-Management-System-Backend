import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { successResponse } from '@common/utils';
import { SynthesizeTrainingTtsDto } from './dto/synthesize-training-tts.dto';
import { TrainingTtsService } from './training-tts.service';

@ApiTags('Training TTS')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('training/tts')
export class TrainingTtsController {
  constructor(private readonly trainingTtsService: TrainingTtsService) {}

  @ApiOperation({
    summary: 'Synthesize DSP training narration with a human-like Google voice',
  })
  @Post()
  async synthesize(@Body() dto: SynthesizeTrainingTtsDto) {
    const result = await this.trainingTtsService.synthesize({
      text: dto.text,
      gender: dto.gender ?? 'female',
      language: dto.language,
    });
    return successResponse(result, 'Training narration audio');
  }
}
