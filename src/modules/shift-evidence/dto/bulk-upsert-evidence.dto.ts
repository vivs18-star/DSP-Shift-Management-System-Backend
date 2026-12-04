import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { CreateShiftEvidenceDto } from './create-shift-evidence.dto';

export class BulkUpsertEvidenceDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateShiftEvidenceDto)
  items: CreateShiftEvidenceDto[];
}
