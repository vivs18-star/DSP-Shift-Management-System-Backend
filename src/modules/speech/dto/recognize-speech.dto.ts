import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

const SPEECH_ENCODINGS = ['WEBM_OPUS', 'OGG_OPUS', 'LINEAR16'] as const;

export class RecognizeSpeechDto {
  @IsString()
  @IsNotEmpty()
  audioBase64: string;

  @IsOptional()
  @IsIn(SPEECH_ENCODINGS)
  encoding?: 'WEBM_OPUS' | 'OGG_OPUS' | 'LINEAR16';

  @IsOptional()
  @IsInt()
  @Min(8000)
  @Max(48000)
  sampleRateHertz?: number;

  @IsOptional()
  @IsString()
  languageCode?: string;
}
