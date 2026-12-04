import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsUUID,
} from 'class-validator';

const toBool = ({ value }: { value: unknown }) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return value;
};

export class ClientAuditExportDto {
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  chats?: boolean;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  notes?: boolean;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  shifts?: boolean;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  files?: boolean;

  /** `zip` (default) or `csv` (tabular-only; files force zip). */
  @IsOptional()
  @IsIn(['zip', 'csv'])
  format?: 'zip' | 'csv';
}

export class BulkClientAuditExportDto extends ClientAuditExportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @IsUUID(undefined, { each: true })
  clientIds!: string[];
}
