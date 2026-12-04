import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { TimeCardAdjustmentField } from '../entities/time-card-adjustment-field.enum';

export class CreateTimeCardAdjustmentDto {
  @ApiProperty()
  @IsUUID()
  visitId: string;

  @ApiProperty({ enum: TimeCardAdjustmentField })
  @IsEnum(TimeCardAdjustmentField)
  fieldToChange: TimeCardAdjustmentField;

  @ApiProperty()
  @IsObject()
  requestedValue: Record<string, unknown>;

  @ApiPropertyOptional()
  @ValidateIf(
    (dto: CreateTimeCardAdjustmentDto) =>
      dto.fieldToChange !== TimeCardAdjustmentField.START_TIME &&
      dto.fieldToChange !== TimeCardAdjustmentField.END_TIME,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  explanation?: string;

  @ApiPropertyOptional()
  @ValidateIf(
    (dto: CreateTimeCardAdjustmentDto) =>
      dto.fieldToChange === TimeCardAdjustmentField.START_TIME ||
      dto.fieldToChange === TimeCardAdjustmentField.END_TIME,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  timeChangeReason?: string;
}

export class DenyTimeCardAdjustmentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  denialReason: string;
}

export class CreateClockOutTimeChangeDto {
  @ApiProperty()
  @IsUUID()
  visitId: string;

  @ApiProperty()
  @IsISO8601()
  requestedEndedAt: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  timeChangeReason: string;
}

export class ApproveClockOutTimeChangeDto {
  @ApiPropertyOptional({
    description:
      'Final approved clock-out time. Defaults to the requested time.',
  })
  @IsOptional()
  @IsISO8601()
  approvedEndedAt?: string;
}

export class RejectClockOutTimeChangeDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  denialReason: string;
}
