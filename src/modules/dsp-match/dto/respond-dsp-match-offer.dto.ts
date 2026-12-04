import { IsIn, IsString } from 'class-validator';

export class RespondDspMatchOfferDto {
  @IsString()
  @IsIn(['yes', 'no'])
  choice: 'yes' | 'no';
}
