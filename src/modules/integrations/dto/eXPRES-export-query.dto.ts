import { Transform } from 'class-transformer';
import { IsArray, IsDateString, IsOptional, IsUUID } from 'class-validator';

const toIdArray = ({ value }: { value: unknown }): string[] | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const items: unknown[] = Array.isArray(value) ? [...value] : [value];
  const ids = items.filter((item): item is string => typeof item === 'string');
  return ids.length > 0 ? ids : undefined;
};

export class eXPRESExportQueryDto {
  @IsOptional()
  @Transform(toIdArray)
  @IsArray()
  @IsUUID('4', { each: true })
  clientId?: string[];

  @IsOptional()
  @Transform(toIdArray)
  @IsArray()
  @IsUUID('4', { each: true })
  dspId?: string[];

  @IsOptional()
  @Transform(toIdArray)
  @IsArray()
  @IsUUID('4', { each: true })
  'clientId[]'?: string[];

  @IsOptional()
  @Transform(toIdArray)
  @IsArray()
  @IsUUID('4', { each: true })
  'dspId[]'?: string[];

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @Transform(toIdArray)
  @IsArray()
  @IsUUID('4', { each: true })
  visitId?: string[];

  @IsOptional()
  @Transform(toIdArray)
  @IsArray()
  @IsUUID('4', { each: true })
  'visitId[]'?: string[];
}
