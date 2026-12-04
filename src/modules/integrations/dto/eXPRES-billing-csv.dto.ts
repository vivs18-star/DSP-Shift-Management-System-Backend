import { Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDateString,
  IsOptional,
  IsUUID,
} from 'class-validator';

const toIdArray = ({ value }: { value: unknown }): string[] | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const items: unknown[] = Array.isArray(value) ? [...value] : [value];
  const ids = items.filter((item): item is string => typeof item === 'string');
  return ids.length > 0 ? ids : undefined;
};

export class eXPRESBillingCsvDto {
  @Transform(toIdArray)
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true })
  visitIds: string[];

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
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  /**
   * "Export/Bill all except flagged": skip timesheets that fail the billing
   * readiness check instead of failing the whole export with 422.
   */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  excludeFlagged?: boolean;
}
