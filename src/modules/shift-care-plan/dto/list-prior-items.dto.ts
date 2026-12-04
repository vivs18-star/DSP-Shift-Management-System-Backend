import { IsDateString, IsOptional, IsUUID } from 'class-validator';

export class ListPriorItemsDto {
  @IsUUID()
  clientId: string;

  @IsOptional()
  @IsDateString()
  sinceIso?: string;
}
