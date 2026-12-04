import { IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';
import { ShiftEvidenceType } from '../entities/shift-evidence.entity';

export class CreateShiftEvidenceDto {
  @IsUUID()
  id: string;

  @IsUUID()
  shiftId: string;

  @IsEnum(ShiftEvidenceType)
  type: ShiftEvidenceType;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsString()
  transcriptText?: string;

  @IsOptional()
  @IsUUID()
  fileId?: string;

  @IsOptional()
  @IsUUID()
  linkedItemId?: string;
}
