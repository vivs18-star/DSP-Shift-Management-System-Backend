import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class CreateThreadDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  participantIds: string[];

  /** Required when `forceNew` creates a named subchat. */
  @ValidateIf((dto: CreateThreadDto) => dto.forceNew === true)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title?: string;

  /** Required unless `forceNew` is true (subchat opened without an initial message). */
  @ValidateIf((dto: CreateThreadDto) => !dto.forceNew)
  @IsString()
  @MaxLength(5000)
  message?: string;

  /** When true, always create a new direct thread instead of reusing an existing 2-party thread. */
  @IsOptional()
  @IsBoolean()
  forceNew?: boolean;
}

export class SendMessageDto {
  @IsUUID()
  threadId: string;

  @IsOptional()
  @IsString()
  message?: string;

  @IsOptional()
  file?: Express.Multer.File;
}
